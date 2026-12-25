package library

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	_ "image/jpeg"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

type limitedBuffer struct {
	bytes.Buffer
	max int
}

func (b *limitedBuffer) Write(p []byte) (int, error) {
	n := len(p)
	if b.Len() < b.max {
		_, _ = b.Buffer.Write(p[:min(len(p), b.max-b.Len())])
	}
	return n, nil
}
func mediaCommand(ctx context.Context, bin string, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, bin, args...)
	// Serial RAW delegates avoid the observed nondeterministic pixels; libvips
	// retains its own two-worker limit and independent jobs can run concurrently.
	cmd.Env = append(os.Environ(), "VIPS_CONCURRENCY=2", "VIPS_DISC_THRESHOLD=64m", "OMP_NUM_THREADS=1", "OPENBLAS_NUM_THREADS=1", "MAGICK_THREAD_LIMIT=1")
	// A decoder descendant must not keep output pipes open after cancellation.
	cmd.WaitDelay = 5 * time.Second
	return cmd
}

func (l *Library) commandOutput(ctx context.Context, bin string, output io.Writer, args ...string) error {
	if strings.HasPrefix(bin, "vips") || bin == "exiftool" {
		release, err := l.acquireCPU(ctx)
		if err != nil {
			return err
		}
		defer release()
	}
	timeout := 2 * time.Minute
	if bin == "vips" {
		timeout = 5 * time.Minute
	} else if bin == "ffmpeg" {
		timeout = 30 * time.Minute
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	cmd := mediaCommand(ctx, bin, args...)
	stderr := &limitedBuffer{max: 4096}
	cmd.Stdout = output
	cmd.Stderr = stderr
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			err = ctx.Err()
		}
		return fmt.Errorf("%s: %w: %s", bin, err, strings.TrimSpace(stderr.String()))
	}
	return nil
}

func (l *Library) command(ctx context.Context, bin string, args ...string) ([]byte, error) {
	out := &limitedBuffer{max: 8 << 20}
	err := l.commandOutput(ctx, bin, out, args...)
	return out.Bytes(), err
}
func tag(m map[string]any, names ...string) string {
	for _, name := range names {
		if v, ok := m[name]; ok {
			return fmt.Sprint(v)
		}
		keys := make([]string, 0, len(m))
		for k := range m {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			if strings.HasSuffix(k, ":"+name) {
				return fmt.Sprint(m[k])
			}
		}
	}
	return ""
}
func number(m map[string]any, names ...string) int {
	v, _ := strconv.ParseFloat(tag(m, names...), 64)
	return int(v)
}
const canonicalUTCFormat = "2006-01-02T15:04:05.000000000Z"

// canonicalCaptureTime derives a fixed-width UTC sort key (exact nanosecond order)
// and local calendar day/month buckets from any stored captured_at string.
func canonicalCaptureTime(raw string) (utc, day, month string) {
	raw = strings.TrimSpace(raw)
	if t, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		localDay := t.In(time.Local).Format("2006-01-02")
		return t.UTC().Format(canonicalUTCFormat), localDay, localDay[:7]
	}
	if t, err := time.ParseInLocation("2006-01-02", raw, time.Local); err == nil {
		localDay := t.Format("2006-01-02")
		return t.UTC().Format(canonicalUTCFormat), localDay, localDay[:7]
	}
	if len(raw) >= 10 && raw[4] == '-' && raw[7] == '-' {
		return raw, raw[:10], raw[:7]
	}
	return raw, "", ""
}

func captureDate(m map[string]any, h Hints) string {
	loc := time.Local
	nativeDate := ""
	if strings.HasPrefix(h.SourceKey, "photokit:") {
		nativeDate = h.CapturedAt
	}
	// Embedded EXIF/QuickTime tags keep their recorded capture offset, while
	// UTC-serialized upload hints (JS toISOString / PhotoKit Date) have no
	// capture timezone and normalize to the configured local timezone.
	candidates := []struct {
		value      string
		useLocalTZ bool
	}{
		{tag(m, "SubSecDateTimeOriginal"), false},
		{tag(m, "DateTimeOriginal"), false},
		{tag(m, "Keys:CreationDate"), false},
		{nativeDate, true},
		{tag(m, "QuickTime:CreateDate"), false},
		{tag(m, "CreateDate"), false},
		{h.CapturedAt, true},
		{h.ModifiedAt, true},
	}
	for _, c := range candidates {
		s := c.value
		if s == "" || strings.HasPrefix(s, "0000") {
			continue
		}
		if len(s) >= 10 && s[4] == ':' {
			s = s[:4] + "-" + s[5:7] + "-" + s[8:]
		}
		for _, format := range []string{time.RFC3339Nano, "2006-01-02 15:04:05.999999999Z07:00", "2006-01-02 15:04:05.999999999-0700", "2006-01-02 15:04:05.999999999", "2006-01-02"} {
			if t, e := time.ParseInLocation(format, s, loc); e == nil && t.Year() >= 1900 {
				if c.useLocalTZ {
					return t.In(loc).Format(time.RFC3339Nano)
				}
				return t.Format(time.RFC3339Nano)
			}
		}
	}
	return time.Now().In(loc).Format(time.RFC3339Nano)
}
func (l *Library) processQueued(parent context.Context, hash string) error {
	unlock := l.lockUpload(hash)
	locked := true
	defer func() {
		if locked {
			unlock()
		}
	}()
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	job := &processingJob{cancel: cancel, done: make(chan struct{})}
	l.processingMu.Lock()
	if l.processing == nil {
		l.processing = map[string]*processingJob{}
	}
	if l.processing[hash] != nil {
		l.processingMu.Unlock()
		return sql.ErrNoRows
	}
	l.processing[hash] = job
	l.processingMu.Unlock()
	defer func() {
		l.processingMu.Lock()
		delete(l.processing, hash)
		close(job.done)
		l.processingMu.Unlock()
	}()
	tx, e := l.DB.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	f, e := scanFile(tx.QueryRow("SELECT "+fileColumns+" FROM files WHERE hash=? AND status='queued'", hash))
	if e != nil {
		return e
	}
	source := ""
	if f.AssetID == "" {
		source = f.Hints.SourceKey
	}
	if e = originalDeletion(tx, hash, source); e != nil {
		return e
	}
	if _, e = tx.Exec("UPDATE files SET status='processing' WHERE hash=?", hash); e != nil {
		return e
	}
	if e = tx.Commit(); e != nil {
		return e
	}
	unlock()
	locked = false
	e = l.process(ctx, f)
	if deleted := originalDeletion(l.DB, hash, ""); deleted != nil {
		return deleted
	}
	return e
}

func (l *Library) process(parent context.Context, f File) (result error) {
	progress := &jobTracker{library: l, hash: f.Hash, jobProgress: jobProgress{StartedAt: now(), Steps: processingSteps(f.Mime)}}
	progress.step("metadata", "processing", nil)
	defer func() { progress.finish(result) }()
	ctx, cancel := context.WithTimeout(parent, 30*time.Minute)
	defer cancel()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	work, e := os.MkdirTemp(filepath.Join(l.Root, "work"), f.Hash+"-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(work)
	// The extension helps RAW/sidecar decoders; the object itself remains content addressed.
	input := filepath.Join(work, "source"+strings.ToLower(filepath.Ext(f.Name)))
	if e = os.Link(l.Object(f.Hash), input); e != nil {
		return e
	}
	meta := map[string]any{}
	raw, extractErr := l.command(ctx, "exiftool", "-j", "-G1", "-n", "-struct", "-api", "LargeFileSupport=1", "-api", "QuickTimeUTC=1", input)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if extractErr == nil {
		var list []map[string]any
		if e = json.Unmarshal(raw, &list); e == nil && len(list) > 0 {
			meta = list[0]
		} else {
			extractErr = fmt.Errorf("metadata decode: %v", e)
		}
	}
	for k := range meta {
		if k == "SourceFile" || strings.HasPrefix(k, "System:") {
			delete(meta, k)
		}
	}
	f.Mime = tag(meta, "MIMEType")
	if f.Mime == "" {
		f.Mime = "application/octet-stream"
	}
	progress.configure(f.Mime)
	progress.result("metadata", extractErr)
	f.Width = number(meta, "ExifImageWidth", "ImageWidth", "SourceImageWidth")
	f.Height = number(meta, "ExifImageHeight", "ImageHeight", "SourceImageHeight")
	f.CapturedAt = captureDate(meta, f.Hints)
	f.ContentID = tag(meta, "ContentIdentifier", "MediaGroupUUID", "AssetIdentifier")
	f.Metadata = json.RawMessage(marshal(meta))
	f.Score = int64(f.Width)*int64(f.Height)*1000 + int64(min(len(meta), 999))*100
	if tag(meta, "GPSLatitude") != "" || f.Hints.Latitude != nil {
		f.Score += 20000
	}
	if tag(meta, "DateTimeOriginal") != "" {
		f.Score += 10000
	}
	if strings.Contains(strings.ToLower(f.Hints.ResourceType), "original") || f.Hints.ResourceType == "photo" {
		f.Score += 50000
	}
	var mediaErr error
	if strings.HasPrefix(f.Mime, "image/") {
		previewInput := input
		// Decode once: RAW decoders are expensive, and both previews and pixel identity need the same samples.
		upright := filepath.Join(work, "upright.v")
		progress.step("decode", "processing", nil)
		progress.encoding("decode", "CPU · 标准像素解码", 0)
		_, decodeErr := l.command(ctx, "vips", "autorot", input, upright)
		if decodeErr == nil {
			progress.result("decode", nil)
		} else {
			progress.step("decode", "skipped", decodeErr)
		}
		progress.step("preview", "processing", nil)
		if decodeErr == nil {
			previewInput = upright
		}
		gpuErr := l.imageDerivativesGPU(ctx, f, meta, input, previewInput, work, progress)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if gpuErr != nil {
			slog.Info("use CPU image derivatives", "hash", f.Hash, "reason", gpuErr)
			progress.step("preview", "processing", nil)
			progress.fallback("preview", gpuErr)
			progress.fallback("thumbnail", gpuErr)
			_, mediaErr = l.command(ctx, "vips", "thumbnail", previewInput, filepath.Join(work, "preview.jpg")+"[Q=92,strip]", "2560", "--size", "down")
			if mediaErr != nil {
				for _, name := range []string{"JpgFromRaw", "PreviewImage", "OtherImage"} {
					embedded, err := l.command(ctx, "exiftool", "-b", "-"+name, input)
					if err != nil || len(embedded) < 100 {
						continue
					}
					previewInput = filepath.Join(work, "embedded.jpg")
					if os.WriteFile(previewInput, embedded, 0600) != nil {
						continue
					}
					embeddedFile := f
					embeddedFile.Mime, embeddedFile.Width, embeddedFile.Height = "image/jpeg", 0, 0
					gpuErr = l.imageDerivativesGPU(ctx, embeddedFile, map[string]any{}, previewInput, previewInput, work, progress)
					if ctx.Err() != nil {
						return ctx.Err()
					}
					if gpuErr == nil {
						mediaErr = nil
						break
					}
					_, mediaErr = l.command(ctx, "vips", "thumbnail", previewInput, filepath.Join(work, "preview.jpg")+"[Q=92,strip]", "2560", "--size", "down")
					if mediaErr == nil {
						break
					}
				}
			}
			if gpuErr != nil {
				progress.result("preview", mediaErr)
			}
			if mediaErr == nil && gpuErr != nil {
				progress.step("thumbnail", "processing", nil)
				_, mediaErr = l.command(ctx, "vips", "thumbnail", previewInput, filepath.Join(work, "thumb.jpg")+"[Q=85,strip]", "640", "--size", "down")
				progress.result("thumbnail", mediaErr)
			}
		}
		if mediaErr == nil {
			for _, s := range []string{"preview", "thumb"} {
				if e = os.Rename(filepath.Join(work, s+".jpg"), l.Derived(f.Hash, "-"+s+".jpg")); e != nil {
					return e
				}
			}
			progress.step("fingerprint", "processing", nil)
			progress.encoding("fingerprint", "CPU · 标准像素指纹", 0)
			f.DHash = perceptual(l.Derived(f.Hash, "-thumb.jpg"))
			// Hash full decoded pixels and their interpretation. No resized or lossy hash triggers automatic grouping.
			if decodeErr == nil {
				header, he := l.command(ctx, "vipsheader", filepath.Join(work, "upright.v"))
				if he == nil {
					sum := sha256.New()
					description := strings.SplitN(string(header), ": ", 2)
					if len(description) == 2 {
						io.WriteString(sum, description[1])
					}
					icc := map[string]any{}
					for key, value := range meta {
						if strings.HasPrefix(key, "ICC-") || strings.HasPrefix(key, "ICC_Profile:") {
							icc[key] = value
						}
					}
					io.WriteString(sum, marshal(icc))
					if l.commandOutput(ctx, "vips", sum, "rawsave", filepath.Join(work, "upright.v"), "/dev/stdout") == nil {
						f.PixelHash = hex.EncodeToString(sum.Sum(nil))
					}
				}
			}
		}
		if mediaErr == nil {
			if f.PixelHash != "" {
				progress.result("fingerprint", nil)
			} else {
				progress.step("fingerprint", "skipped", nil)
			}
		}
	} else if strings.HasPrefix(f.Mime, "video/") {
		duration, _ := strconv.ParseFloat(tag(meta, "Duration"), 64)
		progress.step("thumbnail", "processing", nil)
		mediaErr = l.videoThumbnail(ctx, input, filepath.Join(work, "thumb.jpg"), duration, progress)
		progress.result("thumbnail", mediaErr)
		if mediaErr == nil {
			if e = os.Rename(filepath.Join(work, "thumb.jpg"), l.Derived(f.Hash, "-thumb.jpg")); e != nil {
				return e
			}
		}
	}
	f.Status = "ready"
	f.Error = ""
	if mediaErr != nil {
		f.Status = "error"
		f.Error = mediaErr.Error()
	}
	if extractErr != nil {
		f.Status = "error"
		f.Error = extractErr.Error()
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	progress.step("catalog", "processing", nil)
	result = l.publish(f)
	if result == nil {
		l.Notify()
		if strings.HasPrefix(f.Mime, "video/") {
			l.warmCoverStrip(f.Hash)
		}
	}
	progress.result("catalog", result)
	return result
}
func (l *Library) publish(f File) error {
	tx, e := l.DB.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	current, e := scanFile(tx.QueryRow("SELECT "+fileColumns+" FROM files WHERE hash=?", f.Hash))
	if e != nil {
		return e
	}
	source := ""
	if current.AssetID == "" {
		source = current.Hints.SourceKey
	}
	if e = originalDeletion(tx, f.Hash, source); e != nil {
		return e
	}
	if current.AssetID != "" {
		var exists bool
		if e = tx.QueryRow("SELECT EXISTS(SELECT 1 FROM assets WHERE id=?)", current.AssetID).Scan(&exists); e != nil {
			return e
		}
		if !exists {
			return fmt.Errorf("resource references missing library item")
		}
	}
	var split bool
	if e = tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM decisions d WHERE d.action='split'
 AND NOT EXISTS(SELECT 1 FROM decisions u WHERE u.action='split-restore' AND json_extract(u.detail,'$.splitId')=d.id)
 AND (json_extract(d.detail,'$.from')=? OR json_extract(d.detail,'$.to')=? OR json_extract(d.detail,'$.hash')=?)
 AND d.created_at>COALESCE((SELECT max(created_at) FROM observations WHERE hash=?),''))`, current.AssetID, current.AssetID, f.Hash, f.Hash).Scan(&split); e != nil {
		return e
	}
	grouping := current.AssetID == f.AssetID && !split
	_, e = tx.Exec(`UPDATE files SET mime=?,width=?,height=?,captured_at=?,content_id=?,pixel_hash=?,dhash=?,metadata=?,score=?,status=?,error=? WHERE hash=?`, f.Mime, f.Width, f.Height, f.CapturedAt, f.ContentID, f.PixelHash, f.DHash, string(f.Metadata), f.Score, f.Status, f.Error, f.Hash)
	if e != nil {
		return e
	}
	keys := []string{}
	if e = validateLIVPIdentifier(tx, current.Hints, f.ContentID); e != nil {
		return e
	}
	if current.Hints.SourceKey != "" {
		keys = append(keys, "source:"+current.Hints.SourceKey)
	}
	observations, e := tx.Query("SELECT hints FROM observations WHERE hash=? ORDER BY created_at,id", f.Hash)
	if e != nil {
		return e
	}
	favorite := f.Hints.Favorite
	livpHints := []Hints{}
	for observations.Next() {
		var s string
		_ = observations.Scan(&s)
		var h Hints
		_ = json.Unmarshal([]byte(s), &h)
		if livpSource(h.SourceKey) {
			livpHints = append(livpHints, h)
		}
		if h.SourceKey != "" {
			keys = append(keys, "source:"+h.SourceKey)
		}
		favorite = favorite || h.Favorite
	}
	observations.Close()
	for _, h := range livpHints {
		if e = validateLIVPIdentifier(tx, h, f.ContentID); e != nil {
			return e
		}
	}
	if f.ContentID != "" {
		keys = append(keys, "apple:"+f.ContentID)
	}
	if f.PixelHash != "" {
		keys = append(keys, "pixels:"+f.PixelHash)
	}
	asset := current.AssetID
	skipped := map[string]bool{}
	for _, key := range keys {
		if !grouping {
			break
		}
		var other string
		e = tx.QueryRow("SELECT k.asset_id FROM asset_keys k JOIN assets a ON a.id=k.asset_id WHERE k.key=?", key).Scan(&other)
		if e != nil && e != sql.ErrNoRows {
			return e
		}
		if other != "" {
			request, err := assetDeletion(tx, other)
			if err != nil {
				return err
			}
			if request != "" {
				skipped[key] = true
				continue
			}
			if asset == "" {
				asset = other
			} else if other != asset {
				if e = mergeTx(tx, asset, other, key); e != nil {
					var pending *pendingDeletion
					if errors.Is(e, errTrashStateConflict) || errors.As(e, &pending) {
						skipped[key] = true
						continue
					}
					return e
				}
			}
		}
	}
	if asset == "" {
		asset = ID()
		if _, e = tx.Exec("INSERT INTO assets(id,captured_at,favorite,created_at) VALUES(?,?,?,?)", asset, f.CapturedAt, favorite, now()); e != nil {
			return e
		}
	}
	if _, e = tx.Exec("UPDATE files SET asset_id=? WHERE hash=?", asset, f.Hash); e != nil {
		return e
	}
	for _, key := range keys {
		if !grouping {
			break
		}
		if skipped[key] {
			continue
		}
		if _, e = tx.Exec("INSERT INTO asset_keys VALUES(?,?) ON CONFLICT(key) DO UPDATE SET asset_id=excluded.asset_id", key, asset); e != nil {
			return e
		}
	}
	if favorite && current.AssetID == "" {
		if _, e = tx.Exec("UPDATE assets SET favorite=1 WHERE id=?", asset); e != nil {
			return e
		}
	}
	if e = refreshTx(tx, asset); e != nil {
		return e
	}
	return tx.Commit()
}
func perceptual(path string) string {
	f, e := os.Open(path)
	if e != nil {
		return ""
	}
	defer f.Close()
	im, _, e := image.Decode(f)
	if e != nil {
		return ""
	}
	b := im.Bounds()
	if b.Dx() < 9 || b.Dy() < 8 {
		return ""
	}
	var hash uint64
	var low, high uint32 = 65535, 0
	grey := func(x, y int) uint32 {
		r, g, bl, _ := im.At(b.Min.X+x*(b.Dx()-1)/8, b.Min.Y+y*(b.Dy()-1)/7).RGBA()
		return (r*299 + g*587 + bl*114) / 1000
	}
	for y := 0; y < 8; y++ {
		for x := 0; x < 8; x++ {
			a, c := grey(x, y), grey(x+1, y)
			low = min(low, a)
			high = max(high, a)
			hash <<= 1
			if a > c {
				hash |= 1
			}
		}
	}
	if high-low < 3000 {
		return ""
	}
	return fmt.Sprintf("%016x", hash)
}
