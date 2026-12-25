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
