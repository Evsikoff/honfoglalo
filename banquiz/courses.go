package main

import (
	"bytes"
	"encoding/json"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strconv"
	"strings"
)

type courseSlide struct {
	Number int    `json:"number"`
	HTML   string `json:"html"`
	Image  string `json:"image"`
	Audio  string `json:"audio,omitempty"`
	Game   string `json:"game,omitempty"`
}

var courseCode = regexp.MustCompile(`(?i)^T[1-9][0-9]*$`)
var audioNumber = regexp.MustCompile(`^[^0-9]*([0-9]+)[^0-9]*$`)
var courseEventID = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

func (a *app) courseEvent(w http.ResponseWriter, r *http.Request) {
	dev, ok := deviceID(w, r)
	if !ok {
		return
	}
	var in struct {
		Event        string  `json:"event"`
		Source       string  `json:"source"`
		CompletionID string  `json:"completion_id"`
		AttemptID    *string `json:"attempt_id"`
		Practice     bool    `json:"practice"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	game := in.Event == "game_started" || in.Event == "game_completed"
	if !courseEventID.MatchString(in.CompletionID) || (in.Source != "theory" && in.Source != "debrief") ||
		(game && (in.AttemptID == nil || !courseEventID.MatchString(*in.AttemptID))) ||
		(!game && (in.Event != "course_completed" || in.AttemptID != nil || in.Practice)) {
		writeError(w, http.StatusBadRequest, "Некорректное событие курса")
		return
	}
	code := strings.ToUpper(r.PathValue("dir"))
	dir := a.courseDirs()[code]
	if dir == "" || len(readCourse(a.courses, dir)) == 0 || (game && gameRoot(a.courses, dir) == "") {
		writeError(w, http.StatusNotFound, "Курс или мини-игра не найдены")
		return
	}
	_, err := a.db.rpc(r.Context(), "record_course_event", map[string]any{
		"p_device_id": dev, "p_course_code": code, "p_source": in.Source,
		"p_completion_id": in.CompletionID, "p_event": in.Event,
		"p_attempt_id": in.AttemptID, "p_practice": in.Practice,
	})
	if err != nil {
		writeDBError(w, "record_course_event", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *app) courseDirs() map[string]string {
	if a.courses == nil {
		return nil
	}
	found := map[string]string{}
	dirs, _ := fs.ReadDir(a.courses, ".")
	for _, dir := range dirs {
		if dir.IsDir() && courseCode.MatchString(dir.Name()) {
			found[strings.ToUpper(dir.Name())] = dir.Name()
		}
	}
	return found
}

// Читаем при открытии разбора, чтобы добавлять курсы без пересборки сервера.
func (a *app) courseList(w http.ResponseWriter, r *http.Request) {
	list := map[string][]courseSlide{}
	for code, dir := range a.courseDirs() {
		if slides := readCourse(a.courses, dir); len(slides) > 0 {
			if gameRoot(a.courses, dir) != "" {
				slides[len(slides)-1].Game = "/api/courses/" + dir + "/game/"
			}
			list[code] = slides
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func readCourse(root fs.FS, dir string) []courseSlide {
	files, err := fs.ReadDir(root, dir)
	if err != nil {
		return nil
	}
	var plan string
	var plans []string
	images, audio := map[int]string{}, map[int]string{}
	for _, file := range files {
		if !file.Type().IsRegular() {
			continue
		}
		name := file.Name()
		ext := path.Ext(name)
		stem := strings.TrimSuffix(name, ext)
		var media map[int]string
		switch strings.ToLower(ext) {
		case ".json":
			plans = append(plans, name)
			if strings.EqualFold(name, "steps.json") {
				plan = name
			}
			continue
		case ".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif":
			media = images
		case ".wav", ".mp3", ".ogg", ".m4a", ".aac", ".opus", ".webm":
			media = audio
			match := audioNumber.FindStringSubmatch(stem)
			if match == nil {
				continue
			}
			stem = match[1]
		default:
			continue
		}
		n, err := strconv.Atoi(stem)
		if err != nil || n <= 0 || stem[0] == '+' {
			continue
		}
		if info, err := file.Info(); err != nil || info.Size() == 0 {
			continue
		}
		if media[n] == "" || name == strconv.Itoa(n)+ext {
			media[n] = name
		}
	}
	if plan == "" && len(plans) == 1 {
		plan = plans[0]
	}
	if plan == "" {
		return nil
	}
	var data struct {
		Slides []struct {
			Number int    `json:"Номер"`
			HTML   string `json:"Текст докладчика"`
		} `json:"Слайды"`
	}
	raw, err := fs.ReadFile(root, dir+"/"+plan)
	if err != nil || json.Unmarshal(bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf")), &data) != nil {
		return nil
	}
	var slides []courseSlide
	base := "/api/courses/" + dir + "/"
	for _, step := range data.Slides {
		n := step.Number
		if images[n] == "" {
			return nil // отсутствующий или повторяющийся номер
		}
		slide := courseSlide{Number: n, HTML: step.HTML, Image: base + url.PathEscape(images[n])}
		delete(images, n)
		if audio[n] != "" {
			slide.Audio = base + url.PathEscape(audio[n])
		}
		slides = append(slides, slide)
	}
	return slides
}

// Отдаём только медиа из плана, без JSON, скриптов и списка файлов.
func (a *app) courseMedia(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("file")
	if dir := a.courseDirs()[strings.ToUpper(r.PathValue("dir"))]; dir != "" {
		mediaURL := "/api/courses/" + dir + "/" + url.PathEscape(name)
		for _, slide := range readCourse(a.courses, dir) {
			if mediaURL == slide.Image || mediaURL == slide.Audio {
				w.Header().Set("X-Content-Type-Options", "nosniff")
				http.ServeFileFS(w, r, a.courses, dir+"/"+name)
				return
			}
		}
	}
	http.NotFound(w, r)
}

// Проверяем каждый компонент пути, чтобы не выходить из папки игры по ссылкам.
func gameFile(root fs.FS, dir, name string) bool {
	if !fs.ValidPath(name) || strings.ContainsAny(name, `\:`) || strings.HasPrefix(name, ".") {
		return false
	}
	part, rest, more := strings.Cut(name, "/")
	files, _ := fs.ReadDir(root, dir)
	for _, file := range files {
		if file.Name() != part {
			continue
		}
		if more {
			return file.IsDir() && gameFile(root, dir+"/"+part, rest)
		}
		info, err := file.Info()
		return err == nil && info.Mode().IsRegular() && info.Size() > 0
	}
	return false
}

var gameAsset = regexp.MustCompile(`(?i)\.(js|mjs|css|json|wasm|png|jpe?g|gif|webp|svg|avif|wav|mp3|ogg|m4a|aac|opus|webm|mp4|woff2?|ttf)$`)

// Новая папка games имеет приоритет над прежней game.
func gameRoot(root fs.FS, dir string) string {
	for _, folder := range []string{"games", "game"} {
		if gameFile(root, dir, folder+"/index.html") {
			return folder
		}
	}
	return ""
}

const defaultCourseGameTimer = 20

// courseGameConfig отдаёт настройки мини-игры курса. Время раунда в секундах
// берётся из config по ключу courses.<код>.game.timer.
func (a *app) courseGameConfig(w http.ResponseWriter, r *http.Request) {
	dir := a.courseDirs()[strings.ToUpper(r.PathValue("dir"))]
	if dir == "" || gameRoot(a.courses, dir) == "" {
		http.NotFound(w, r)
		return
	}
	key := "courses." + strings.ToLower(dir) + ".game.timer"
	timer := defaultCourseGameTimer
	if a.config != nil {
		value, err := a.config.configValue(r.Context(), key)
		if err != nil {
			log.Printf("course game config %s: %v, используем %d с", key, err, defaultCourseGameTimer)
		} else if n, err := strconv.Atoi(strings.TrimSpace(value)); err == nil && n > 0 {
			timer = n
		} else {
			log.Printf("course game config %s: ожидается положительное целое число секунд, получено %q", key, value)
		}
	}
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	writeJSON(w, http.StatusOK, map[string]int{"timer": timer})
}

func (a *app) courseGame(w http.ResponseWriter, r *http.Request) {
	dir := a.courseDirs()[strings.ToUpper(r.PathValue("dir"))]
	folder := ""
	if dir != "" {
		folder = gameRoot(a.courses, dir)
	}
	if folder == "" {
		http.NotFound(w, r)
		return
	}
	name := folder + "/index.html"
	if asset := r.PathValue("asset"); asset != "" && asset != "index.html" {
		if !gameAsset.MatchString(asset) || !gameFile(a.courses, dir, folder+"/"+asset) {
			http.NotFound(w, r)
			return
		}
		name = folder + "/" + asset
		// В изолированном iframe запросы модулей, шрифтов и данных имеют origin null.
		w.Header().Set("Access-Control-Allow-Origin", "*")
	}
	w.Header().Set("Content-Security-Policy", "sandbox allow-scripts; frame-ancestors 'self'")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFileFS(w, r, a.courses, dir+"/"+name)
}
