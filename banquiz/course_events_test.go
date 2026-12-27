package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestCourseEvents(t *testing.T) {
	const run = "fe3f52ed-0f47-4d54-bd90-64249ac726b4"
	const attempt = "18f38cbe-7199-4153-8db7-697b996083e1"
	db := &fakeDB{reply: func(string, map[string]any) (json.RawMessage, error) { return nil, nil }}
	files := fstest.MapFS{
		"t3/steps.json":       {Data: []byte(`{"Слайды":[{"Номер":1}]}`)},
		"t3/1.jpg":            {Data: []byte("slide")},
		"t3/games/index.html": {Data: []byte("game")},
	}
	handler := (&app{db: db, courses: files}).routes()
	post := func(device, code, event, source, courseID, gameID string, practice bool, want int) {
		t.Helper()
		data := map[string]any{"event": event, "source": source, "completion_id": courseID,
			"practice": practice, "user_id": "untrusted", "device_id": "untrusted"}
		if gameID != "" {
			data["attempt_id"] = gameID
		}
		body, _ := json.Marshal(data)
		req := httptest.NewRequest("POST", "/api/courses/"+code+"/events", strings.NewReader(string(body)))
		req.Header.Set("X-Device-Id", device)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s: %d вместо %d, %s", event, w.Code, want, w.Body)
		}
	}
	post("", "T3", "course_completed", "theory", run, "", false, 401)
	post("device-01", "T3", "course_completed", "other", run, "", false, 400)
	post("device-01", "T3", "unknown", "theory", run, "", false, 400)
	post("device-01", "T3", "game_completed", "theory", run, "", false, 400)
	post("device-01", "T3", "course_completed", "theory", run, attempt, false, 400)
	post("device-01", "T3", "game_started", "debrief", "bad", attempt, true, 400)
	post("device-01", "T42", "course_completed", "theory", run, "", false, 404)
	if len(db.calls) != 0 {
		t.Fatal("некорректное событие отправлено в базу")
	}
	for _, source := range []string{"theory", "debrief"} {
		post("device-01", "t3", "course_completed", source, run, "", false, 204)
		c := db.last(t)
		if c.fn != "record_course_event" || c.args["p_device_id"] != "device-01" || c.args["p_course_code"] != "T3" ||
			c.args["p_event"] != "course_completed" || c.args["p_source"] != source ||
			c.args["p_completion_id"] != run || c.args["p_attempt_id"] != nil {
			t.Fatalf("параметры курса: %+v", c)
		}
		for _, event := range []string{"game_started", "game_completed"} {
			post("device-01", "T3", event, source, run, attempt, true, 204)
			args := db.last(t).args
			if args["p_event"] != event || args["p_attempt_id"] != attempt || args["p_practice"] != true {
				t.Fatalf("параметры игры: %+v", args)
			}
		}
	}
	delete(files, "t3/games/index.html")
	post("device-01", "T3", "game_started", "theory", run, attempt, false, 404)
	post("device-01", "T3", "course_completed", "theory", run, "", false, 204)
	db.reply = func(string, map[string]any) (json.RawMessage, error) { return nil, errors.New("offline") }
	post("device-01", "T3", "course_completed", "theory", run, "", false, http.StatusBadGateway)
}
