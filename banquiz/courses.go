package main

import (
	"bytes"
	"encoding/json"
	"io/fs"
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
}

var courseCode = regexp.MustCompile(`(?i)^T[1-9][0-9]*$`)
var audioNumber = regexp.MustCompile(`^[^0-9]*([0-9]+)[^0-9]*$`)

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
