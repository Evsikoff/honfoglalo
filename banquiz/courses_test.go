package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"
)

func TestCourses(t *testing.T) {
	fsys := fstest.MapFS{}
	add := func(name, data string) { fsys[name] = &fstest.MapFile{Data: []byte(data)} }
	add("t1/STEPS.JSON", "\ufeff"+`{"Слайды":[{"Номер":10,"Текст докладчика":"<b>Первый</b>"},{"Номер":1}]}`)
	add("t1/10.JPG", "slide10")
	add("t1/01.png", "slide1")
	add("t1/Текст 10.WAV", "audio10")
	add("t1/generator.py", "private")
	add("t1/2.jpg", "unused")
	add("T2/plan.json", `{"Слайды":[{"Номер":1}]}`)
	add("T2/1.webp", "ok")
	for dir, plan := range map[string]string{
		"T3": `{}`, "t4": `{"Слайды":[]}`, "t5": `bad`,
		"T6":    `{"Слайды":[{"Номер":1},{"Номер":1}]}`,
		"t7":    `{"Слайды":[{"Номер":1},{"Номер":2}]}`,
		"other": `{"Слайды":[{"Номер":1}]}`,
	} {
		add(dir+"/steps.json", plan)
		add(dir+"/1.jpg", "ok")
	}
	add("t7/2.jpg", "")
	add("T8/1.jpg", "missing plan")
	handler := (&app{courses: fsys}).routes()
	get := func(path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		return w
	}
	var list map[string][]courseSlide
	if err := json.Unmarshal(get("/api/courses").Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if len(list) != 2 || len(list["T1"]) != 2 || len(list["T2"]) != 1 {
		t.Fatalf("курсы: %+v", list)
	}
	first, second := list["T1"][0], list["T1"][1]
	if first.Number != 10 || first.HTML != "<b>Первый</b>" || second.Audio != "" || get(first.Image).Body.String() != "slide10" || get(second.Image).Body.String() != "slide1" {
		t.Fatalf("порядок, текст, изображение или озвучка: %+v", list)
	}
	req := httptest.NewRequest("GET", first.Audio, nil)
	req.Header.Set("Range", "bytes=1-3")
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	if w.Code != http.StatusPartialContent || w.Body.String() != "udi" {
		t.Fatalf("перемотка: %d %q", w.Code, w.Body.String())
	}
	for _, file := range []string{"generator.py", "STEPS.JSON", "2.jpg", "..%2Fsecret.jpg"} {
		if w := get("/api/courses/t1/" + file); w.Code != 404 {
			t.Errorf("доступен %s: %d", file, w.Code)
		}
	}
	delete(fsys, "t1/10.JPG")
	if len(readCourse(fsys, "t1")) != 0 {
		t.Fatal("курс без изображения")
	}
}

func TestCourseGameConfig(t *testing.T) {
	files := fstest.MapFS{
		"t2/steps.json":       {Data: []byte(`{"Слайды":[{"Номер":1}]}`)},
		"t2/1.jpg":            {Data: []byte("slide")},
		"t2/games/index.html": {Data: []byte("game")},
	}
	db := &fakeDB{config: map[string]string{"courses.t2.game.timer": " 35 "}}
	handler := (&app{courses: files, config: db}).routes()
	get := func(url string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", url, nil))
		return w
	}
	check := func(want int) {
		t.Helper()
		w := get("/api/courses/t2/game/config")
		var out map[string]int
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil || out["timer"] != want {
			t.Fatalf("таймер: %d %q, ожидалось %d", w.Code, w.Body.String(), want)
		}
		if w.Header().Get("Access-Control-Allow-Origin") != "*" || w.Header().Get("Cache-Control") != "no-store" ||
			w.Header().Get("X-Content-Type-Options") != "nosniff" {
			t.Fatalf("заголовки: %v", w.Header())
		}
	}
	check(35)
	db.config["courses.t2.game.timer"] = "abc"
	check(defaultCourseGameTimer)
	delete(db.config, "courses.t2.game.timer")
	check(defaultCourseGameTimer)
	delete(files, "t2/games/index.html")
	if w := get("/api/courses/t2/game/config"); w.Code != 404 {
		t.Fatalf("без игры: %d", w.Code)
	}
}

func TestCourseGame(t *testing.T) {
	files := fstest.MapFS{
		"t1/steps.json":           {Data: []byte(`{"Слайды":[{"Номер":5},{"Номер":1}]}`)},
		"t1/5.jpg":                {Data: []byte("first")},
		"t1/1.jpg":                {Data: []byte("last")},
		"t1/game/index.html":      {Data: []byte("folder game")},
		"t1/game/js/main.js":      {Data: []byte("script")},
		"t1/game/.private.json":   {Data: []byte("hidden")},
		"t1/game/generator.py":    {Data: []byte("private")},
		"T2/steps.json":           {Data: []byte(`{"Слайды":[{"Номер":1}]}`)},
		"T2/1.jpg":                {Data: []byte("only")},
		"T2/games/index.html":     {Data: []byte("second game")},
		"T2/games/assets/app.css": {Data: []byte("body{}")},
		"T2/game/index.html":      {Data: []byte("old ignored")},
		"T3/steps.json":           {Data: []byte(`{"Слайды":[{"Номер":1}]}`)},
		"T3/1.jpg":                {Data: []byte("third")},
		"T3/games/index.html":     {Data: []byte("new wins")},
		"T3/games/js/new.js":      {Data: []byte("new script")},
		"T3/game/index.html":      {Data: []byte("old loses")},
		"T3/game/js/old.js":       {Data: []byte("old script")},
		"t4/steps.json":           {Data: []byte(`{"Слайды":[{"Номер":1}]}`)},
		"t4/1.jpg":                {Data: []byte("fourth")},
		"t4/games/index.html":     {Data: nil},
		"t4/game/index.html":      {Data: []byte("fallback game")},
	}
	handler := (&app{courses: files}).routes()
	get := func(url string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", url, nil))
		return w
	}
	catalog := func() map[string][]courseSlide {
		var courses map[string][]courseSlide
		if err := json.Unmarshal(get("/api/courses").Body.Bytes(), &courses); err != nil {
			t.Fatal(err)
		}
		return courses
	}
	courses := catalog()
	if courses["T1"][0].Game != "" || courses["T1"][1].Game != "/api/courses/t1/game/" ||
		courses["T2"][0].Game != "/api/courses/T2/game/" ||
		courses["T3"][0].Game != "/api/courses/T3/game/" ||
		courses["T4"][0].Game != "/api/courses/t4/game/" {
		t.Fatalf("игра должна принадлежать только последнему слайду своего курса: %+v", courses)
	}
	for url, want := range map[string]string{
		"/api/courses/T1/game/":               "folder game",
		"/api/courses/t1/game/js/main.js":     "script",
		"/api/courses/t2/game/":               "second game",
		"/api/courses/T2/game/assets/app.css": "body{}",
		"/api/courses/t3/game/":               "new wins",
		"/api/courses/t3/game/js/new.js":      "new script",
		"/api/courses/t4/game/":               "fallback game",
	} {
		if w := get(url); w.Code != 200 || w.Body.String() != want || w.Header().Get("Content-Security-Policy") == "" || w.Header().Get("X-Content-Type-Options") != "nosniff" {
			t.Errorf("%s: %d %q", url, w.Code, w.Body.String())
		}
	}
	// Из выбранной папки не отдаются файлы соседней.
	if w := get("/api/courses/t3/game/js/old.js"); w.Code != 404 {
		t.Errorf("файл старой папки доступен при выбранной новой: %d", w.Code)
	}
	for _, file := range []string{"js/", "generator.py", ".private.json", "..%2fsteps.json"} {
		if w := get("/api/courses/t1/game/" + file); w.Code != 404 {
			t.Errorf("доступен %s: %d", file, w.Code)
		}
	}
	delete(files, "t1/game/index.html")
	delete(files, "T2/game/index.html")
	files["T2/games/index.html"].Data = nil
	files["t4/game/index.html"].Data = nil
	courses = catalog()
	if courses["T1"][1].Game != "" || courses["T2"][0].Game != "" || courses["T4"][0].Game != "" ||
		get("/api/courses/t1/game/").Code != 404 || get("/api/courses/t2/game/").Code != 404 || get("/api/courses/t4/game/").Code != 404 {
		t.Fatal("пустая или отсутствующая игра доступна")
	}
}
