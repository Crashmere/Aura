package library

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"
)

type Library struct {
	DB               *sql.DB
	Root             string
	UploadMu         sync.Mutex
	uploads          map[string]*uploadLock
	processingMu     sync.Mutex
	processing       map[string]*processingJob
	deletionMu       sync.Mutex
	deletionAttempts map[string]time.Time
	playbackMu       sync.Mutex
	playback         *playbackCache
	runtimeCtx       context.Context
	Wake             chan struct{}
	gpuOnce          sync.Once
	gpuAvailable     bool
	imageGPUMu       sync.Mutex
	imageGPUIdle     []*imageGPUWorker
	ProcessingLimits ProcessingLimits
	gpuSlots         chan struct{}
	cpuSlots         chan struct{}
	backgroundGPU    chan struct{}
	backgroundCPU    chan struct{}
	dinoMu           sync.RWMutex
	dinoStatus       dinoStatus
	dinoRecords      map[string]dinoRecord
	dinoActive       *processingJob
	dinoHashes       map[string]bool
	dinoItems        map[string]dinoItem
	dinoDelta        map[string]dinoItem
	dinoWake         chan struct{}
	videoMu          sync.RWMutex
	videoRecords     map[string]videoFeatureRecord
	videoStatus      dinoStatus
	videoActive      *processingJob
	videoHash        string
	videoWake        chan struct{}
	facetMu          sync.Mutex
	timeMu           sync.Mutex
	cacheMu          sync.Mutex
	cache            map[string]catalogCache
	cacheBuilds      sync.Map
}

type uploadLock struct {
	mu    sync.Mutex
	users int
}

type processingJob struct {
	cancel context.CancelFunc
	done   chan struct{}
}

var errTrashStateConflict = errors.New("照片的删除状态不同，请先统一状态再合并")

type pendingDeletion struct{ request string }

func (e *pendingDeletion) Error() string {
	return "照片正在永久删除，不能再修改或恢复"
}

func (l *Library) lockUpload(hash string) func() {
	l.UploadMu.Lock()
	if l.uploads == nil {
		l.uploads = map[string]*uploadLock{}
	}
	lock := l.uploads[hash]
	if lock == nil {
		lock = &uploadLock{}
		l.uploads[hash] = lock
	}
	lock.users++
	l.UploadMu.Unlock()
	lock.mu.Lock()
	return func() {
		lock.mu.Unlock()
		l.UploadMu.Lock()
		lock.users--
		if lock.users == 0 {
			delete(l.uploads, hash)
		}
		l.UploadMu.Unlock()
	}
}

type Hints struct {
	Name         string   `json:"name"`
	Hash         string   `json:"hash"`
	Size         int64    `json:"size"`
	CapturedAt   string   `json:"capturedAt,omitempty"`
	ModifiedAt   string   `json:"modifiedAt,omitempty"`
	SourceKey    string   `json:"sourceKey,omitempty"`
	ResourceType string   `json:"resourceType,omitempty"`
	From         string   `json:"from,omitempty"`
	To           string   `json:"to,omitempty"`
	Latitude     *float64 `json:"latitude,omitempty"`
	Longitude    *float64 `json:"longitude,omitempty"`
	Favorite     bool     `json:"favorite,omitempty"`
}

type File struct {
	Hash       string          `json:"hash"`
	AssetID    string          `json:"assetId"`
	Name       string          `json:"name"`
	Size       int64           `json:"size"`
	Mime       string          `json:"mime"`
	Width      int             `json:"width"`
	Height     int             `json:"height"`
	Rotation   int             `json:"rotation"`
	Cover      *CoverSelection `json:"cover,omitempty"`
	CapturedAt string          `json:"capturedAt"`
	ContentID  string          `json:"contentId,omitempty"`
	PixelHash  string          `json:"pixelHash,omitempty"`
	DHash      string          `json:"dhash,omitempty"`
	Metadata   json.RawMessage `json:"metadata"`
	Score      int64           `json:"score"`
	Status     string          `json:"status"`
	Error      string          `json:"error,omitempty"`
	Hints      Hints           `json:"hints"`
	CreatedAt  string          `json:"createdAt"`
	livpGroups []Hints
}

type Asset struct {
	ID              string              `json:"id"`
	Primary         string              `json:"primary"`
	Motion          string              `json:"motion,omitempty"`
	CapturedAt      string              `json:"capturedAt"`
	Kind            string              `json:"kind"`
	Favorite        bool                `json:"favorite"`
	TrashedAt       string              `json:"trashedAt,omitempty"`
	Name            string              `json:"name"`
	Width           int                 `json:"width"`
	Height          int                 `json:"height"`
	Rotation        int                 `json:"rotation"`
	MotionRotation  int                 `json:"motionRotation,omitempty"`
	Cover           *CoverSelection     `json:"cover,omitempty"`
	Size            int64               `json:"size"`
	Status          string              `json:"status"`
	Variants        int                 `json:"variants"`
	ImageVersions   int                 `json:"imageVersions"`
	Grouping        string              `json:"grouping,omitempty"`
	Duration        float64             `json:"duration,omitempty"`
	FrameRate       float64             `json:"frameRate,omitempty"`
	MotionDuration  float64             `json:"motionDuration,omitempty"`
	MotionFrameRate float64             `json:"motionFrameRate,omitempty"`
	DeletionPending bool                `json:"deletionPending,omitempty"`
	Albums          []AlbumReference    `json:"albums"`
	SimilarCounts   *assetSimilarCounts `json:"similarCounts,omitempty"`
}

const schema = `
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=10000;
CREATE TABLE IF NOT EXISTS assets (
 id TEXT PRIMARY KEY, primary_hash TEXT NOT NULL DEFAULT '', motion_hash TEXT NOT NULL DEFAULT '',
 captured_at TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'photo', favorite INTEGER NOT NULL DEFAULT 0,
 trashed_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS files (
 hash TEXT PRIMARY KEY, asset_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, size INTEGER NOT NULL,
 mime TEXT NOT NULL DEFAULT '', width INTEGER NOT NULL DEFAULT 0, height INTEGER NOT NULL DEFAULT 0,
 captured_at TEXT NOT NULL DEFAULT '', content_id TEXT NOT NULL DEFAULT '', pixel_hash TEXT NOT NULL DEFAULT '',
 dhash TEXT NOT NULL DEFAULT '', metadata TEXT NOT NULL DEFAULT '{}', score INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'queued', error TEXT NOT NULL DEFAULT '', hints TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS files_asset ON files(asset_id);
CREATE INDEX IF NOT EXISTS files_status ON files(status,created_at);
CREATE INDEX IF NOT EXISTS files_pixels ON files(pixel_hash) WHERE pixel_hash != '';
CREATE INDEX IF NOT EXISTS assets_time ON assets(trashed_at,captured_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS asset_keys (key TEXT PRIMARY KEY, asset_id TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS keys_asset ON asset_keys(asset_id);
CREATE TABLE IF NOT EXISTS uploads (id TEXT PRIMARY KEY, hints TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'uploading', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS observations (id TEXT PRIMARY KEY, hash TEXT NOT NULL, hints TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS decisions (id TEXT PRIMARY KEY, action TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS albums (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS album_assets (
 album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
 asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
 PRIMARY KEY(album_id,asset_id)
);
CREATE INDEX IF NOT EXISTS album_assets_asset ON album_assets(asset_id);
CREATE INDEX IF NOT EXISTS decisions_action ON decisions(action,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS uploads_state_time ON uploads(state,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS observations_hash ON observations(hash,created_at,id);
CREATE INDEX IF NOT EXISTS assets_favorite_time ON assets(favorite,trashed_at,captured_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS assets_kind_time ON assets(kind,trashed_at,captured_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS assets_primary ON assets(primary_hash);
CREATE INDEX IF NOT EXISTS assets_day ON assets(trashed_at,substr(captured_at,1,10),captured_at DESC,id DESC);
PRAGMA user_version=1;
`

func Open(root string) (*Library, error) {
	root, err := filepath.Abs(root)
	if err != nil {
		return nil, err
	}
	for _, d := range []string{"", "assets", "derived", "incoming", "work"} {
		if err = os.MkdirAll(filepath.Join(root, d), 0700); err != nil {
			return nil, err
		}
	}
	db, err := sql.Open("sqlite", filepath.Join(root, "aura.sqlite"))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if _, err = db.Exec(schema); err != nil {
		db.Close()
		return nil, err
	}
	l := &Library{DB: db, Root: root, Wake: make(chan struct{}, 1), dinoWake: make(chan struct{}, 1), videoWake: make(chan struct{}, 1), cache: map[string]catalogCache{}}
	if err = l.initializeIndexes(); err != nil {
		db.Close()
		return nil, err
	}
	limits := DefaultProcessingLimits()
	_ = l.ConfigureProcessing(limits.Workers, limits.GPUOperations)
	return l, nil
}
func ID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b[:])
}
func now() string                            { return time.Now().UTC().Format(time.RFC3339Nano) }
func (l *Library) Object(hash string) string { return filepath.Join(l.Root, "assets", hash[:2], hash) }
func (l *Library) Derived(hash, suffix string) string {
	return filepath.Join(l.Root, "derived", hash+suffix)
}
func (l *Library) Notify() {
	select {
	case l.Wake <- struct{}{}:
	default:
	}
	select {
	case l.dinoWake <- struct{}{}:
	default:
	}
	select {
	case l.videoWake <- struct{}{}:
	default:
	}
}
func marshal(v any) string { b, _ := json.Marshal(v); return string(b) }

var fileColumns = "hash,asset_id,name,size,mime,width,height,captured_at,content_id,pixel_hash,dhash,metadata,score,status,error,hints,created_at," + fileRotationSQL + "," + coverSQL("files.hash")

type scanner interface{ Scan(...any) error }

func scanFile(row scanner) (f File, err error) {
	var meta, hints, cover string
	err = row.Scan(&f.Hash, &f.AssetID, &f.Name, &f.Size, &f.Mime, &f.Width, &f.Height, &f.CapturedAt, &f.ContentID, &f.PixelHash, &f.DHash, &meta, &f.Score, &f.Status, &f.Error, &hints, &f.CreatedAt, &f.Rotation, &cover)
	f.Metadata = json.RawMessage(meta)
	_ = json.Unmarshal([]byte(hints), &f.Hints)
	_ = json.Unmarshal([]byte(cover), &f.Cover)
	return
}
func (l *Library) File(hash string) (File, error) {
	return scanFile(l.DB.QueryRow("SELECT "+fileColumns+" FROM files WHERE hash=?", hash))
}
func (l *Library) Files(asset string) ([]File, error) {
	return filesForAsset(l.DB, asset)
}

func filesForAsset(q queryer, asset string) ([]File, error) {
	rows, err := q.Query("SELECT "+fileColumns+" FROM files WHERE asset_id=? ORDER BY score DESC,created_at", asset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []File{}
	for rows.Next() {
		f, e := scanFile(rows)
		if e != nil {
			return nil, e
		}
		out = append(out, f)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	if err = loadLIVPGroups(q, asset, out); err != nil {
		return nil, err
	}
	return out, nil
}

var assetSelectColumns = `SELECT a.id,a.primary_hash,a.motion_hash,a.captured_at,a.kind,a.favorite,a.trashed_at,
 f.name,f.width,f.height,f.size,f.status,(SELECT count(*) FROM files v WHERE v.asset_id=a.id),
 EXISTS(SELECT 1 FROM deletion_pending p WHERE p.asset_id=a.id),
 CASE WHEN a.kind='video' THEN f.metadata ELSE '{}' END, ` + imageVersionsSQL + `, ` + groupingSQL + `,
 ` + rotationSQL("f.hash") + `, ` + rotationSQL("a.motion_hash") + `, ` + coverSQL("f.hash") + `,
 COALESCE((SELECT m.metadata FROM files m WHERE m.hash=a.motion_hash),'{}'),
 (SELECT json_group_array(json_object('id',id,'name',name)) FROM
 (SELECT al.id,al.name FROM album_assets aa JOIN albums al ON al.id=aa.album_id
 WHERE aa.asset_id=a.id ORDER BY al.name COLLATE NOCASE,al.id))`

var assetSelect = assetSelectColumns + ` FROM assets a JOIN files f ON f.hash=a.primary_hash `

func scanAsset(row scanner) (a Asset, err error) {
	var rawMetadata, cover, motionMetadata, albums string
	err = row.Scan(&a.ID, &a.Primary, &a.Motion, &a.CapturedAt, &a.Kind, &a.Favorite, &a.TrashedAt, &a.Name, &a.Width, &a.Height, &a.Size, &a.Status, &a.Variants, &a.DeletionPending, &rawMetadata, &a.ImageVersions, &a.Grouping, &a.Rotation, &a.MotionRotation, &cover, &motionMetadata, &albums)
	_ = json.Unmarshal([]byte(cover), &a.Cover)
	if err == nil {
		err = json.Unmarshal([]byte(albums), &a.Albums)
	}
	if err == nil && a.Kind == "video" {
		var metadata map[string]any
		if json.Unmarshal([]byte(rawMetadata), &metadata) == nil {
			duration, _ := strconv.ParseFloat(tag(metadata, "Duration"), 64)
			if duration > 0 && !math.IsInf(duration, 0) {
				a.Duration = duration
			}
			frameRate, _ := strconv.ParseFloat(tag(metadata, "VideoFrameRate"), 64)
			if frameRate > 0 && !math.IsInf(frameRate, 0) {
				a.FrameRate = frameRate
			}
		}
	}
	if err == nil && a.Kind == "live" {
		var metadata map[string]any
		if json.Unmarshal([]byte(motionMetadata), &metadata) == nil {
			a.MotionDuration = positiveMetadataNumber(metadata, "Duration")
			a.MotionFrameRate = positiveMetadataNumber(metadata, "VideoFrameRate")
		}
	}
	return
}

func positiveMetadataNumber(metadata map[string]any, key string) float64 {
	value, _ := strconv.ParseFloat(tag(metadata, key), 64)
	if value > 0 && !math.IsInf(value, 0) && !math.IsNaN(value) {
		return value
	}
	return 0
}
func (l *Library) Asset(id string) (Asset, error) {
	return scanAsset(l.DB.QueryRow(assetSelect+"WHERE a.id=?", id))
}

// Group membership is reversible: originals and observations survive every merge.
func mergeTx(tx *sql.Tx, keep, drop, reason string) error {
	if keep == drop || drop == "" {
		return nil
	}
	for _, id := range []string{keep, drop} {
		request, e := assetDeletion(tx, id)
		if e != nil {
			return e
		}
		if request != "" {
			return &pendingDeletion{request: request}
		}
	}
	var keepTrash, dropTrash string
	if e := tx.QueryRow("SELECT trashed_at FROM assets WHERE id=?", keep).Scan(&keepTrash); e != nil {
		return e
	}
	if e := tx.QueryRow("SELECT trashed_at FROM assets WHERE id=?", drop).Scan(&dropTrash); e != nil {
		return e
	}
	if (keepTrash == "") != (dropTrash == "") {
		return errTrashStateConflict
	}
	rows, e := tx.Query("SELECT hash FROM files WHERE asset_id=?", drop)
	if e != nil {
		return e
	}
	hashes := []string{}
	for rows.Next() {
		var h string
		_ = rows.Scan(&h)
		hashes = append(hashes, h)
	}
	rows.Close()
	if _, e = tx.Exec("UPDATE files SET asset_id=? WHERE asset_id=?", keep, drop); e != nil {
		return e
	}
	if _, e = tx.Exec("UPDATE asset_keys SET asset_id=? WHERE asset_id=?", keep, drop); e != nil {
		return e
	}
	if _, e = tx.Exec("UPDATE assets SET favorite=MAX(favorite,COALESCE((SELECT favorite FROM assets WHERE id=?),0)) WHERE id=?", drop, keep); e != nil {
		return e
	}
	if _, e = tx.Exec("INSERT OR IGNORE INTO album_assets(album_id,asset_id) SELECT album_id,? FROM album_assets WHERE asset_id=?", keep, drop); e != nil {
		return e
	}
	if _, e = tx.Exec("DELETE FROM assets WHERE id=?", drop); e != nil {
		return e
	}
	_, e = tx.Exec("INSERT INTO decisions(id,action,detail,created_at) VALUES(?,?,?,?)", ID(), "merge", marshal(map[string]any{"keep": keep, "drop": drop, "files": hashes, "reason": reason}), now())
	return e
}

var errPrimarySelection = errors.New("请选择当前项目中的照片或视频作为主版本")

func setPrimaryTx(tx *sql.Tx, id, hash string) error {
	var valid bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM files WHERE hash=? AND asset_id=?
 AND (mime LIKE 'image/%' OR mime LIKE 'video/%'))`, hash, id).Scan(&valid); err != nil {
		return err
	}
	if !valid {
		return errPrimarySelection
	}
	_, err := tx.Exec("INSERT INTO decisions(id,action,detail,created_at) VALUES(?,?,?,?)", ID(), "primary", marshal(map[string]string{"asset": id, "hash": hash}), now())
	return err
}

func refreshTx(tx *sql.Tx, id string) error {
	var primary, motion, date, mime string
	// Preferences follow original hashes when groups are merged or split.
	e := tx.QueryRow(`SELECT f.hash,f.captured_at,f.mime FROM decisions d
 JOIN files f ON f.hash=json_extract(d.detail,'$.hash')
 WHERE d.action='primary' AND f.asset_id=? AND (f.mime LIKE 'image/%' OR f.mime LIKE 'video/%')
 ORDER BY d.created_at DESC,d.id DESC LIMIT 1`, id).Scan(&primary, &date, &mime)
	if e == sql.ErrNoRows {
		e = tx.QueryRow(`SELECT hash,captured_at,mime FROM files WHERE asset_id=? ORDER BY CASE WHEN mime LIKE 'image/%' THEN 0 WHEN mime LIKE 'video/%' THEN 1 ELSE 2 END,score DESC,hash LIMIT 1`, id).Scan(&primary, &date, &mime)
	}
	if e != nil {
		return e
	}
	rows, e := tx.Query("SELECT hash,mime,content_id,hints FROM files WHERE asset_id=?", id)
	if e != nil {
		return e
	}
	files := []File{}
	for rows.Next() {
		var file File
		var hints string
		if e = rows.Scan(&file.Hash, &file.Mime, &file.ContentID, &hints); e != nil {
			break
		}
		if e = json.Unmarshal([]byte(hints), &file.Hints); e != nil {
			break
		}
		files = append(files, file)
	}
	if e == nil {
		e = rows.Err()
	}
	rows.Close()
	if e != nil {
		return e
	}
	// A chosen still must keep its own native motion after merging Live Photos.
	if e = loadLIVPGroups(tx, id, files); e != nil {
		return e
	}
	if paired := rotationTargets(files, primary); len(paired) == 2 {
		motion = paired[1].Hash
	}
	kind := "photo"
	if strings.HasPrefix(mime, "video/") {
		kind = "video"
		motion = ""
	} else if motion != "" {
		kind = "live"
	}
	_, e = tx.Exec("UPDATE assets SET primary_hash=?,motion_hash=?,captured_at=?,kind=? WHERE id=?", primary, motion, date, kind, id)
	return e
}
func (l *Library) remember(h Hints) error {
	tx, e := l.DB.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	if e = rememberTx(tx, h); e != nil {
		return e
	}
	return tx.Commit()
}

func rememberTx(tx *sql.Tx, h Hints) error {
	if e := originalDeletion(tx, h.Hash, h.SourceKey); e != nil {
		return e
	}
	if livpSource(h.SourceKey) {
		var contentID string
		if err := tx.QueryRow("SELECT COALESCE((SELECT content_id FROM files WHERE hash=?),'')", h.Hash).Scan(&contentID); err != nil {
			return err
		}
		if err := validateLIVPIdentifier(tx, h, contentID); err != nil {
			return err
		}
	}
	_, e := tx.Exec("INSERT INTO observations VALUES(?,?,?,?)", ID(), h.Hash, marshal(h), now())
	if e != nil {
		return e
	}
	if h.SourceKey != "" {
		var asset, other string
		_ = tx.QueryRow("SELECT asset_id FROM files WHERE hash=?", h.Hash).Scan(&asset)
		if asset != "" {
			key := "source:" + h.SourceKey
			_ = tx.QueryRow("SELECT asset_id FROM asset_keys WHERE key=?", key).Scan(&other)
			if other != "" && other != asset {
				if e = mergeTx(tx, asset, other, "source resource group"); e != nil {
					var pending *pendingDeletion
					if errors.Is(e, errTrashStateConflict) || errors.As(e, &pending) {
						return nil
					}
					return e
				}
				if e = refreshTx(tx, asset); e != nil {
					return e
				}
			}
			if _, e = tx.Exec("INSERT INTO asset_keys VALUES(?,?) ON CONFLICT(key) DO UPDATE SET asset_id=excluded.asset_id", key, asset); e != nil {
				return e
			}
			if livpSource(h.SourceKey) {
				return refreshTx(tx, asset)
			}
		}
	}
	return nil
}
func (l *Library) Check(ctx context.Context) error {
	var result string
	if e := l.DB.QueryRowContext(ctx, "PRAGMA quick_check").Scan(&result); e != nil {
		return e
	}
	if result != "ok" {
		return fmt.Errorf("database check: %s", result)
	}
	return nil
}

// CheckData must not initialize schema or switch journaling on a recovery point.
func CheckData(ctx context.Context, root string) error {
	path, err := filepath.Abs(filepath.Join(root, "aura.sqlite"))
	if err != nil {
		return err
	}
	u := url.URL{Scheme: "file", Path: path, RawQuery: "mode=ro"}
	db, err := sql.Open("sqlite", u.String())
	if err != nil {
		return err
	}
	defer db.Close()
	var version int
	if err = db.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version != 1 {
		return fmt.Errorf("unsupported schema version: %d", version)
	}
	l := Library{DB: db}
	return l.Check(ctx)
}
