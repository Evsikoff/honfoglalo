package main

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
)

type fakeAnswerGenerator struct {
	calls         int
	question      string
	correctAnswer string
	answers       []string
	err           error
}

func (f *fakeAnswerGenerator) generateWrongAnswers(_ context.Context, question, correctAnswer string) ([]string, error) {
	f.calls++
	f.question = question
	f.correctAnswer = correctAnswer
	return f.answers, f.err
}

func TestGenerateWrongAnswersAPI(t *testing.T) {
	a, db := newTestApp(func(string, map[string]any) (json.RawMessage, error) {
		return json.RawMessage(`[]`), nil
	})
	generator := &fakeAnswerGenerator{answers: []string{"Лондон", "Берлин", "Мадрид"}}
	a.ai = generator

	code, out := do(t, a.routes(), "POST", "/api/editor/generate-wrong-answers", dev,
		`{"text":"  Столица Франции?  ","correct_answer":" Париж "}`)
	if code != 200 {
		t.Fatalf("status = %d, response = %v", code, out)
	}
	answers, ok := out["answers"].([]any)
	if !ok || len(answers) != 3 || answers[0] != "Лондон" {
		t.Fatalf("answers = %v", out["answers"])
	}
	if generator.question != "Столица Франции?" || generator.correctAnswer != "Париж" {
		t.Fatalf("аргументы генератора: %q, %q", generator.question, generator.correctAnswer)
	}
	if c := db.last(t); c.fn != "editor_list_difficulties" || c.args["device_id"] != dev {
		t.Fatalf("проверка права: %+v", c)
	}

	for _, body := range []string{`{}`, `{"text":"Вопрос"}`, `{"correct_answer":"Ответ"}`, `{"text":" ","correct_answer":"Ответ"}`} {
		if code, _ := do(t, a.routes(), "POST", "/api/editor/generate-wrong-answers", dev, body); code != 400 {
			t.Errorf("%s: status = %d, want 400", body, code)
		}
	}
	if generator.calls != 1 {
		t.Fatalf("некорректные запросы не должны вызывать ИИ: calls = %d", generator.calls)
	}
}

func TestGenerateWrongAnswersUnavailable(t *testing.T) {
	a, _ := newTestApp(func(string, map[string]any) (json.RawMessage, error) {
		return json.RawMessage(`[]`), nil
	})
	code, _ := do(t, a.routes(), "POST", "/api/editor/generate-wrong-answers", dev,
		`{"text":"Вопрос","correct_answer":"Ответ"}`)
	if code != 503 {
		t.Fatalf("status = %d, want 503", code)
	}
}

func TestGenerateWrongAnswersChecksPrivilege(t *testing.T) {
	a, _ := newTestApp(func(string, map[string]any) (json.RawMessage, error) {
		return nil, &dbError{Code: "42501", Message: "no privilege"}
	})
	generator := &fakeAnswerGenerator{answers: []string{"1", "2", "3"}}
	a.ai = generator
	code, _ := do(t, a.routes(), "POST", "/api/editor/generate-wrong-answers", dev,
		`{"text":"Вопрос","correct_answer":"Ответ"}`)
	if code != 403 || generator.calls != 0 {
		t.Fatalf("status = %d, generator calls = %d", code, generator.calls)
	}
}

func TestGenerateWrongAnswersFailure(t *testing.T) {
	a, _ := newTestApp(func(string, map[string]any) (json.RawMessage, error) {
		return json.RawMessage(`[]`), nil
	})
	a.ai = &fakeAnswerGenerator{err: errors.New("test failure")}
	code, out := do(t, a.routes(), "POST", "/api/editor/generate-wrong-answers", dev,
		`{"text":"Вопрос","correct_answer":"Ответ"}`)
	if code != 502 || out["error"] == "" {
		t.Fatalf("status = %d, response = %v", code, out)
	}
}
