package library

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math"
	"math/bits"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
)

type similarItem struct {
	ID, Date string
	Value    uint64
	Ratio    float64
}

type similarPair struct {
	Left     string             `json:"left"`
	Right    string             `json:"right"`
	Distance int                `json:"distance"`
	Source   string             `json:"source,omitempty"`
	Score    float32            `json:"score,omitempty"`
	Media    string             `json:"media,omitempty"`
	Coverage float32            `json:"coverage,omitempty"`
	Samples  []videoMatchSample `json:"samples,omitempty"`
}

type similarMatch struct {
	Item     similarItem
	Distance int
}

func pairKey(left, right string) string {
	if left > right {
		left, right = right, left
	}
	return left + "|" + right
}

func (l *Library) ignoredPairs() (map[string]bool, error) {
	rows, e := l.DB.Query("SELECT action,detail FROM decisions WHERE action IN ('similar-ignore','similar-restore') ORDER BY created_at DESC,id DESC")
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	ignored := map[string]bool{}
	for rows.Next() {
		var action, detail string
		if e = rows.Scan(&action, &detail); e != nil {
			return nil, e
		}
		var pair similarPair
		if e = json.Unmarshal([]byte(detail), &pair); e != nil {
			return nil, e
		}
		key := pairKey(pair.Left, pair.Right)
		if _, seen := ignored[key]; !seen {
			ignored[key] = action == "similar-ignore"
		}
	}
	return ignored, rows.Err()
}

type similarQueryOptions struct {
	TimeRelation  string
	AlbumRelation string
	Sort          string
}

func (o similarQueryOptions) active() bool {
	return o.TimeRelation != "all" || o.AlbumRelation != "all" || o.Sort != "default"
}

func parseSimilarQueryOptions(q url.Values) (similarQueryOptions, error) {
	opts := similarQueryOptions{
		TimeRelation:  q.Get("timeRelation"),
		AlbumRelation: q.Get("albumRelation"),
		Sort:          q.Get("sort"),
	}
	if opts.TimeRelation == "" {
		opts.TimeRelation = "all"
	}
	if opts.AlbumRelation == "" {
		opts.AlbumRelation = "all"
	}
	if opts.Sort == "" {
		opts.Sort = "default"
	}
	switch opts.TimeRelation {
	case "all", "close", "sameDay", "crossDay":
	default:
		return opts, fmt.Errorf("拍摄时间关系筛选无效")
	}
	switch opts.AlbumRelation {
	case "all", "sameAlbum", "outsideSameAlbum", "unfiled":
	default:
		return opts, fmt.Errorf("相片集关系筛选无效")
	}
	switch opts.Sort {
	case "default", "timeDiffAsc", "capturedDesc":
	default:
		return opts, fmt.Errorf("排序方式无效")
	}
	if q.Get("cursor") != "" && opts.active() {
		return opts, fmt.Errorf("筛选与排序需配合页码分页使用，不能与游标同时使用")
	}
	return opts, nil
}

type similarAssetMeta struct {
	CapturedAt string
	Time       time.Time
	HasTime    bool
	Day        string
	Albums     map[string]bool
}

func parseCapturedInstant(raw string) (time.Time, bool, string) {
	if raw == "" {
		return time.Time{}, false, ""
	}
	if t, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return t, true, t.In(time.Local).Format("2006-01-02")
	}
	if len(raw) >= 10 && raw[4] == '-' && raw[7] == '-' {
		return time.Time{}, false, raw[:10]
	}
	return time.Time{}, false, ""
}

func (l *Library) similarAssetMetaMap(ctx context.Context) (map[string]similarAssetMeta, error) {
	value, err := l.cachedCatalog(ctx, "similar-asset-meta", "library", func() (any, error) {
		rows, err := l.DB.QueryContext(ctx, `SELECT id,captured_at FROM assets WHERE trashed_at=''`)
		if err != nil {
			return nil, err
		}
		meta := map[string]similarAssetMeta{}
		for rows.Next() {
			var id, captured string
			if err = rows.Scan(&id, &captured); err != nil {
				break
			}
			t, hasTime, day := parseCapturedInstant(captured)
			meta[id] = similarAssetMeta{
				CapturedAt: captured,
				Time:       t,
				HasTime:    hasTime,
				Day:        day,
			}
		}
		if err == nil {
			err = rows.Err()
		}
		rows.Close()
		if err != nil {
			return nil, err
		}
		arows, err := l.DB.QueryContext(ctx, `SELECT asset_id,album_id FROM album_assets`)
		if err != nil {
			return nil, err
		}
		for arows.Next() {
			var assetID, albumID string
			if err = arows.Scan(&assetID, &albumID); err != nil {
				break
			}
			entry, ok := meta[assetID]
			if !ok {
				continue
			}
			if entry.Albums == nil {
				entry.Albums = map[string]bool{}
			}
			entry.Albums[albumID] = true
			meta[assetID] = entry
		}
		if err == nil {
			err = arows.Err()
		}
		arows.Close()
		if err != nil {
			return nil, err
		}
		return meta, nil
	})
	if err != nil {
		return nil, err
	}
	return value.(map[string]similarAssetMeta), nil
}

func shareAnyAlbum(a, b map[string]bool) bool {
	if len(a) == 0 || len(b) == 0 {
		return false
	}
	if len(a) > len(b) {
		a, b = b, a
	}
	for id := range a {
		if b[id] {
			return true
		}
	}
	return false
}

func (l *Library) filterAndSortSimilarPairs(ctx context.Context, pairs []similarPair, opts similarQueryOptions) ([]similarPair, error) {
	if !opts.active() {
		return pairs, nil
	}
	meta, err := l.similarAssetMetaMap(ctx)
	if err != nil {
		return nil, err
	}
	filtered := make([]similarPair, 0, len(pairs))
	for _, pair := range pairs {
		left := meta[pair.Left]
		right := meta[pair.Right]
		switch opts.TimeRelation {
		case "close":
			if !left.HasTime || !right.HasTime {
				continue
			}
			diff := left.Time.Sub(right.Time)
			if diff < 0 {
				diff = -diff
			}
			if diff > 5*time.Minute {
				continue
			}
		case "sameDay":
			if left.Day == "" || right.Day == "" || left.Day != right.Day {
				continue
			}
		case "crossDay":
			if left.Day == "" || right.Day == "" || left.Day == right.Day {
				continue
			}
		}
		switch opts.AlbumRelation {
		case "sameAlbum":
			if !shareAnyAlbum(left.Albums, right.Albums) {
				continue
			}
		case "outsideSameAlbum":
			if shareAnyAlbum(left.Albums, right.Albums) {
				continue
			}
		case "unfiled":
			if len(left.Albums) > 0 && len(right.Albums) > 0 {
				continue
			}
		}
		filtered = append(filtered, pair)
	}
	if opts.Sort == "default" || len(filtered) <= 1 {
		return filtered, nil
	}
	type sortEntry struct {
		pair       similarPair
		hasDiff    bool
		diffNanos  int64
		hasMaxTime bool
		maxTime    int64
		minTime    int64
		maxDay     string
	}
	entries := make([]sortEntry, len(filtered))
	for i, pair := range filtered {
		left := meta[pair.Left]
		right := meta[pair.Right]
		e := sortEntry{pair: pair}
		if left.HasTime && right.HasTime {
			e.hasDiff = true
			e.hasMaxTime = true
			lNano, rNano := left.Time.UnixNano(), right.Time.UnixNano()
			if lNano >= rNano {
				e.diffNanos = lNano - rNano
				e.maxTime, e.minTime = lNano, rNano
			} else {
				e.diffNanos = rNano - lNano
				e.maxTime, e.minTime = rNano, lNano
			}
		} else if left.HasTime {
			e.hasMaxTime = true
			e.maxTime = left.Time.UnixNano()
		} else if right.HasTime {
			e.hasMaxTime = true
			e.maxTime = right.Time.UnixNano()
		}
		if left.Day >= right.Day {
			e.maxDay = left.Day
		} else {
			e.maxDay = right.Day
		}
		entries[i] = e
	}
	sort.Slice(entries, func(i, j int) bool {
		a, b := entries[i], entries[j]
		switch opts.Sort {
		case "timeDiffAsc":
			if a.hasDiff != b.hasDiff {
				return a.hasDiff
			}
			if a.hasDiff && a.diffNanos != b.diffNanos {
				return a.diffNanos < b.diffNanos
			}
			if a.pair.Score != b.pair.Score {
				return a.pair.Score > b.pair.Score
			}
			if a.pair.Distance != b.pair.Distance {
				return a.pair.Distance < b.pair.Distance
			}
		case "capturedDesc":
			if a.hasMaxTime != b.hasMaxTime {
				return a.hasMaxTime
			}
			if a.hasMaxTime && a.maxTime != b.maxTime {
				return a.maxTime > b.maxTime
			}
			if a.maxDay != b.maxDay {
				return a.maxDay > b.maxDay
			}
			if a.hasDiff && b.hasDiff && a.minTime != b.minTime {
				return a.minTime > b.minTime
			}
			if a.pair.Score != b.pair.Score {
				return a.pair.Score > b.pair.Score
			}
			if a.pair.Distance != b.pair.Distance {
				return a.pair.Distance < b.pair.Distance
			}
		}
		if a.pair.Left != b.pair.Left {
			return a.pair.Left < b.pair.Left
		}
		return a.pair.Right < b.pair.Right
	})
	for i, e := range entries {
		filtered[i] = e.pair
	}
	return filtered, nil
}

func (l *Library) buildDHashPairs(ctx context.Context) ([]similarPair, error) {
	value, err := l.cachedCatalog(ctx, "dhash-index", "library", func() (any, error) { return l.buildDHashIndex(ctx) })
	if err != nil {
		return nil, err
	}
	index := value.(*dhashIndex)
	ignored, err := l.ignoredPairs()
	if err != nil {
		return nil, err
	}
	items := []similarPair{}
	for i := range index.items {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		item := index.items[i]
		matches := index.matches(i)
		sort.Slice(matches, func(a, b int) bool { return matches[a].Item.ID < matches[b].Item.ID })
		for _, match := range matches {
			if ignored[pairKey(item.ID, match.Item.ID)] {
				continue
			}
			items = append(items, similarPair{Left: match.Item.ID, Right: item.ID, Distance: match.Distance, Source: "dhash"})
		}
	}
	return items, nil
}

func (l *Library) similar(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	if q.Get("media") == "video" {
		l.similarVideo(w, r)
		return
	}
	if media := q.Get("media"); media != "" && media != "photo" {
		fail(w, 400, "媒体类型无效")
		return
	}
	if source := q.Get("source"); source == "dino" {
		l.similarDINO(w, r)
		return
	} else if source != "" && source != "dhash" {
		fail(w, 400, "相似类型无效")
		return
	}
	opts, err := parseSimilarQueryOptions(q)
	if err != nil {
		fail(w, 400, err)
		return
	}
	paged := q.Get("paged") == "true"
	if paged && (q.Has("page") || opts.active()) {
		limit := pageLimit(q, 50, 240)
		value, err := l.cachedCatalog(r.Context(), "dhash-pairs", "review", func() (any, error) { return l.buildDHashPairs(r.Context()) })
		if err != nil {
			fail(w, 500, err)
			return
		}
		pairs, err := l.filterAndSortSimilarPairs(r.Context(), value.([]similarPair), opts)
		if err != nil {
			fail(w, 500, err)
			return
		}
		start, page, err := similarNumberedPage(q, len(pairs), limit)
		if err != nil {
			fail(w, 400, err)
			return
		}
		if page == 0 {
			page = 1
		}
		end := min(len(pairs), start+limit)
		items := pairs[start:end]
		l.writeSimilar(w, r, items, "", true, false, len(pairs), page, limit)
		return
	}
	limit := 100
	cursorDate, cursorItem, cursorMatch := "", "", ""
	if paged {
		limit = pageLimit(q, 50, 240)
		if cursor := q.Get("cursor"); cursor != "" {
			raw, e := base64.RawURLEncoding.DecodeString(cursor)
			parts := strings.SplitN(string(raw), "|", 3)
			if e != nil || len(parts) != 3 || parts[0] == "" || !validID.MatchString(parts[1]) || !validID.MatchString(parts[2]) {
				fail(w, 400, "分页位置无效")
				return
			}
			cursorDate, cursorItem, cursorMatch = parts[0], parts[1], parts[2]
		}
	}
	value, err := l.cachedCatalog(r.Context(), "dhash-index", "library", func() (any, error) { return l.buildDHashIndex(r.Context()) })
	if err != nil {
		fail(w, 500, err)
		return
	}
	index := value.(*dhashIndex)
	ignored, err := l.ignoredPairs()
	if err != nil {
		fail(w, 500, err)
		return
	}
	start := 0
	if cursorDate != "" {
		start = sort.Search(len(index.items), func(i int) bool {
			item := index.items[i]
			return item.Date < cursorDate || item.Date == cursorDate && item.ID <= cursorItem
		})
	}
	items := []similarPair{}
	cursors := []string{}
	for i := start; i < len(index.items) && len(items) <= limit; i++ {
		if r.Context().Err() != nil {
			return
		}
		item := index.items[i]
		matches := index.matches(i)
		sort.Slice(matches, func(i, j int) bool { return matches[i].Item.ID < matches[j].Item.ID })
		for _, match := range matches {
			if item.Date == cursorDate && item.ID == cursorItem && match.Item.ID <= cursorMatch {
				continue
			}
			if ignored[pairKey(item.ID, match.Item.ID)] {
				continue
			}
			items = append(items, similarPair{Left: match.Item.ID, Right: item.ID, Distance: match.Distance, Source: "dhash"})
			cursors = append(cursors, item.Date+"|"+item.ID+"|"+match.Item.ID)
			if len(items) > limit {
				break
			}
		}
	}
	next := ""
	if len(items) > limit {
		items = items[:limit]
		next = base64.RawURLEncoding.EncodeToString([]byte(cursors[limit-1]))
	}
	l.writeSimilar(w, r, items, next, paged, false, -1, 0, limit)
}

func similarityScoreRange(q url.Values) (float32, float32, error) {
	values := [2]float64{.7, 1}
	for i, key := range []string{"minScore", "maxScore"} {
		if q.Get(key) == "" {
			continue
		}
		score, err := strconv.ParseFloat(q.Get(key), 64)
		if err != nil || math.IsNaN(score) || math.IsInf(score, 0) || score < .7 || score > 1 {
			return 0, 0, fmt.Errorf("特征相似度上下限须在 70%% 到 100%% 之间")
		}
		values[i] = score
	}
	if values[0] > values[1] {
		return 0, 0, fmt.Errorf("特征相似度下限不能大于上限")
	}
	return float32(values[0]), float32(values[1]), nil
}

func filterSimilarScores(pairs []similarPair, minScore, maxScore float32) []similarPair {
	// Both DINO lists are score-sorted; select a range without changing the cached snapshot.
	start := sort.Search(len(pairs), func(i int) bool { return min(pairs[i].Score, 1) <= maxScore })
	end := start + sort.Search(len(pairs)-start, func(i int) bool { return min(pairs[start+i].Score, 1) < minScore })
	return pairs[start:end]
}

func similarNumberedPage(q url.Values, total, limit int) (start, page int, err error) {
	if !q.Has("page") {
		return 0, 0, nil
	}
	page, err = strconv.Atoi(q.Get("page"))
	if err != nil || page < 1 || q.Get("cursor") != "" {
		return 0, 0, fmt.Errorf("页码须为正整数，且不能与游标同时使用")
	}
	// A dismissal or index update can remove the requested last page.
	page = min(page, max(1, (total+limit-1)/limit))
	return (page - 1) * limit, page, nil
}

func (l *Library) similarDINO(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	minScore, maxScore, err := similarityScoreRange(q)
	if err != nil {
		fail(w, 400, err)
		return
	}
	opts, err := parseSimilarQueryOptions(q)
	if err != nil {
		fail(w, 400, err)
		return
	}
	limit := 100
	paged := q.Get("paged") == "true"
	if paged {
		limit = pageLimit(q, 50, 240)
	}
	var cursor struct {
		Score float32 `json:"score"`
		Left  string  `json:"left"`
		Right string  `json:"right"`
	}
	if value := q.Get("cursor"); value != "" {
		raw, err := base64.RawURLEncoding.DecodeString(value)
		if err != nil || json.Unmarshal(raw, &cursor) != nil || !validID.MatchString(cursor.Left) || !validID.MatchString(cursor.Right) || cursor.Score < .7 || cursor.Score > 1.001 {
			fail(w, 400, "分页位置无效")
			return
		}
	}
	value, err := l.cachedCatalog(r.Context(), "dino-pairs", "review", func() (any, error) { return l.buildDINOPairs(r.Context()) })
	if err != nil {
		fail(w, 500, err)
		return
	}
	pairs := filterSimilarScores(value.([]similarPair), minScore, maxScore)
	pairs, err = l.filterAndSortSimilarPairs(r.Context(), pairs, opts)
	if err != nil {
		fail(w, 500, err)
		return
	}
	start, page, err := similarNumberedPage(q, len(pairs), limit)
	if err != nil {
		fail(w, 400, err)
		return
	}
	if cursor.Left != "" {
		start = sort.Search(len(pairs), func(i int) bool {
			p := pairs[i]
			return p.Score < cursor.Score || p.Score == cursor.Score && (p.Left > cursor.Left || p.Left == cursor.Left && p.Right > cursor.Right)
		})
	}
	end := min(len(pairs), start+limit)
	items := pairs[start:end]
	next := ""
	if !opts.active() && end < len(pairs) && len(items) > 0 {
		last := items[len(items)-1]
		next = base64.RawURLEncoding.EncodeToString([]byte(marshal(map[string]any{"score": last.Score, "left": last.Left, "right": last.Right})))
	}
	l.writeSimilar(w, r, items, next, paged, true, len(pairs), page, limit)
}

func (l *Library) buildDINOPairs(ctx context.Context) ([]similarPair, error) {
	ignored, err := l.ignoredPairs()
	if err != nil {
		return nil, err
	}
	rows, err := l.DB.QueryContext(ctx, `SELECT a.id,f.hash,f.dhash,f.width,f.height FROM assets a
 JOIN files f ON f.hash=a.primary_hash WHERE a.trashed_at='' AND f.status='ready' AND NOT EXISTS(SELECT 1 FROM deletion_hashes p WHERE p.hash=f.hash)`)
	if err != nil {
		return nil, err
	}
	type entry struct {
		id, hash, dhash string
		width, height   int
	}
	assets := map[string]entry{}
	for rows.Next() {
		var item entry
		if err = rows.Scan(&item.id, &item.hash, &item.dhash, &item.width, &item.height); err != nil {
			break
		}
		assets[item.hash] = item
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		return nil, err
	}
	records := l.dinoRecordSnapshot()
	pairs := map[string]similarPair{}
	for hash, record := range records {
		if record.Error != "" {
			continue
		}
		left, exists := assets[hash]
		if !exists {
			continue
		}
		for _, match := range record.Matches {
			right, exists := assets[match.Hash]
			target, indexed := records[match.Hash]
			if !exists || !indexed || target.Error != "" || left.id == right.id || match.Score < .7 {
				continue
			}
			a, b := orderedDINO(left.id, right.id)
			key := pairKey(a, b)
			if ignored[key] {
				continue
			}
			lh, le := strconv.ParseUint(left.dhash, 16, 64)
			rh, re := strconv.ParseUint(right.dhash, 16, 64)
			if le == nil && re == nil && left.height > 0 && right.height > 0 && bits.OnesCount64(lh^rh) <= 4 && math.Abs(float64(left.width)/float64(left.height)-float64(right.width)/float64(right.height)) < .03 {
				continue
			}
			if previous, ok := pairs[key]; !ok || previous.Score < match.Score {
				pairs[key] = similarPair{Left: a, Right: b, Source: "dino", Score: match.Score}
			}
		}
	}
	items := make([]similarPair, 0, len(pairs))
	for _, pair := range pairs {
		items = append(items, pair)
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].Score != items[j].Score {
			return items[i].Score > items[j].Score
		}
		if items[i].Left != items[j].Left {
			return items[i].Left < items[j].Left
		}
		return items[i].Right < items[j].Right
	})
	return items, nil
}

func (l *Library) writeSimilar(w http.ResponseWriter, r *http.Request, items []similarPair, next string, paged, dino bool, total, page, pageSize int) {
	if !paged {
		writeJSON(w, 200, items)
		return
	}
	ids := map[string]bool{}
	for _, pair := range items {
		ids[pair.Left] = true
		ids[pair.Right] = true
	}
	cards, err := l.assetCards(r.Context(), ids)
	if err != nil {
		fail(w, 500, err)
		return
	}
	counts, err := l.similarCounts(r.Context())
	if err != nil {
		fail(w, 500, err)
		return
	}
	source := "dhash"
	if dino {
		source = "dino"
	}
	if total < 0 {
		total = counts[source]
	}
	out := map[string]any{"items": items, "next": next, "assets": cards, "total": total, "counts": counts}
	if page > 0 {
		out["page"], out["pageSize"] = page, pageSize
	}
	if dino {
		out["index"] = l.dinoSnapshot()
	}
	writeJSON(w, 200, out)
}

func (l *Library) similarCounts(ctx context.Context) (map[string]int, error) {
	value, err := l.cachedCatalog(ctx, "similar-counts", "review", func() (any, error) {
		value, err := l.cachedCatalog(ctx, "dhash-index", "library", func() (any, error) { return l.buildDHashIndex(ctx) })
		if err != nil {
			return nil, err
		}
		index := value.(*dhashIndex)
		ignored, err := l.ignoredPairs()
		if err != nil {
			return nil, err
		}
		count := 0
		for i, item := range index.items {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
			for _, match := range index.matches(i) {
				if !ignored[pairKey(item.ID, match.Item.ID)] {
					count++
				}
			}
		}
		value, err = l.cachedCatalog(ctx, "dino-pairs", "review", func() (any, error) { return l.buildDINOPairs(ctx) })
		if err != nil {
			return nil, err
		}
		return map[string]int{"dhash": count, "dino": len(value.([]similarPair))}, nil
	})
	if err != nil {
		return nil, err
	}
	return value.(map[string]int), nil
}

func (l *Library) ignoreSimilar(w http.ResponseWriter, r *http.Request) {
	var pair similarPair
	if !decode(w, r, &pair) {
		return
	}
	if !validID.MatchString(pair.Left) || !validID.MatchString(pair.Right) || pair.Left == pair.Right {
		fail(w, 400, "请选择两张不同照片")
		return
	}
	if pair.Left > pair.Right {
		pair.Left, pair.Right = pair.Right, pair.Left
	}
	ignored := r.Method == http.MethodPost
	action := "similar-restore"
	if ignored {
		action = "similar-ignore"
	}
	tx, e := l.DB.Begin()
	if e != nil {
		fail(w, 500, e)
		return
	}
	defer tx.Rollback()
	if ignored {
		var count int
		if e = tx.QueryRow("SELECT count(*) FROM assets WHERE id IN (?,?) AND trashed_at=''", pair.Left, pair.Right).Scan(&count); e != nil {
			fail(w, 500, e)
			return
		}
		if count != 2 {
			fail(w, 404, "照片不存在或已移入最近删除")
			return
		}
	}
	var previous string
	e = tx.QueryRow(`SELECT action FROM decisions WHERE action IN ('similar-ignore','similar-restore')
 AND json_extract(detail,'$.left')=? AND json_extract(detail,'$.right')=? ORDER BY created_at DESC,id DESC LIMIT 1`, pair.Left, pair.Right).Scan(&previous)
	if e != nil && e != sql.ErrNoRows {
		fail(w, 500, e)
		return
	}
	if previous != action {
		if _, e = tx.Exec("INSERT INTO decisions(id,action,detail,created_at) VALUES(?,?,?,?)", ID(), action, marshal(map[string]string{"left": pair.Left, "right": pair.Right}), now()); e != nil {
			fail(w, 500, e)
			return
		}
	}
	if e = tx.Commit(); e != nil {
		fail(w, 500, e)
		return
	}
	writeJSON(w, 200, map[string]bool{"ignored": ignored})
}

func (l *Library) ignoreSimilarBatch(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Pairs []similarPair `json:"pairs"`
	}
	if !decode(w, r, &body) {
		return
	}
	if len(body.Pairs) == 0 || len(body.Pairs) > 200 {
		fail(w, 400, "每次请选择 1-200 组相似候选")
		return
	}
	seen := map[string]bool{}
	normalized := make([]similarPair, 0, len(body.Pairs))
	for _, p := range body.Pairs {
		if !validID.MatchString(p.Left) || !validID.MatchString(p.Right) || p.Left == p.Right {
			fail(w, 400, "候选组包含无效的照片标识")
			return
		}
		left, right := p.Left, p.Right
		if left > right {
			left, right = right, left
		}
		key := left + "|" + right
		if seen[key] {
			continue
		}
		seen[key] = true
		normalized = append(normalized, similarPair{Left: left, Right: right})
	}
	ignored := r.Method == http.MethodPost
	action := "similar-restore"
	if ignored {
		action = "similar-ignore"
	}
	tx, e := l.DB.BeginTx(r.Context(), nil)
	if e != nil {
		fail(w, 500, e)
		return
	}
	defer tx.Rollback()
	activeAssets := map[string]bool{}
	if ignored {
		idSet := map[string]bool{}
		for _, p := range normalized {
			idSet[p.Left] = true
			idSet[p.Right] = true
		}
		args := make([]any, 0, len(idSet))
		for id := range idSet {
			args = append(args, id)
		}
		rows, err := tx.QueryContext(r.Context(), "SELECT id FROM assets WHERE trashed_at='' AND id IN ("+strings.TrimSuffix(strings.Repeat("?,", len(args)), ",")+")", args...)
		if err != nil {
			fail(w, 500, err)
			return
		}
		for rows.Next() {
			var id string
			if err = rows.Scan(&id); err != nil {
				break
			}
			activeAssets[id] = true
		}
		if err == nil {
			err = rows.Err()
		}
		rows.Close()
		if err != nil {
			fail(w, 500, err)
			return
		}
	}
	applied := make([]map[string]string, 0, len(normalized))
	eligible := 0
	ts := now()
	for _, p := range normalized {
		if ignored && (!activeAssets[p.Left] || !activeAssets[p.Right]) {
			continue
		}
		eligible++
		var previous string
		err := tx.QueryRowContext(r.Context(), `SELECT action FROM decisions WHERE action IN ('similar-ignore','similar-restore')
 AND json_extract(detail,'$.left')=? AND json_extract(detail,'$.right')=? ORDER BY created_at DESC,id DESC LIMIT 1`, p.Left, p.Right).Scan(&previous)
		if err != nil && err != sql.ErrNoRows {
			fail(w, 500, err)
			return
		}
		if previous != action {
			if _, err = tx.ExecContext(r.Context(), "INSERT INTO decisions(id,action,detail,created_at) VALUES(?,?,?,?)", ID(), action, marshal(map[string]string{"left": p.Left, "right": p.Right}), ts); err != nil {
				fail(w, 500, err)
				return
			}
			applied = append(applied, map[string]string{"left": p.Left, "right": p.Right})
		}
	}
	if ignored && eligible == 0 {
		fail(w, 404, "所选候选照片不存在或已移入最近删除")
		return
	}
	if e = tx.Commit(); e != nil {
		fail(w, 500, e)
		return
	}
	writeJSON(w, 200, map[string]any{"ignored": ignored, "count": len(applied), "pairs": applied})
}
