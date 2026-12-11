package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
)

func TestGeminiUsesProxyAndHighThinking(t *testing.T) {
	targetCalls := 0
	target := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		targetCalls++
	}))
	defer target.Close()

	var gotPath, gotKey, gotBody string
	var absoluteURI bool
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotKey = r.Header.Get("x-goog-api-key")
		absoluteURI = r.URL.IsAbs()
		body, _ := io.ReadAll(r.Body)
		gotBody = string(body)
		w.Header().Set("Content-Type", "application/json")
		io.WriteString(w, `{"candidates":[{"content":{"parts":[{"thought":true,"text":"рассуждение"},{"text":"[\"Лондон\",\"Берлин\",\"Мадрид\"]"}]}}]}`)
	}))
	defer proxy.Close()

	g, err := newGemini(target.URL, "test-key", proxy.URL)
	if err != nil {
		t.Fatal(err)
	}
	answers, err := g.generateWrongAnswers(context.Background(), "Столица Франции?", "Париж", 35)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"Лондон", "Берлин", "Мадрид"}; !reflect.DeepEqual(answers, want) {
		t.Fatalf("answers = %v, want %v", answers, want)
	}
	if targetCalls != 0 || !absoluteURI {
		t.Fatalf("запрос должен идти через прокси: targetCalls=%d, absoluteURI=%v", targetCalls, absoluteURI)
	}
	if gotPath != "/v1beta/models/gemini-4-hydrogen:generateContent" || gotKey != "test-key" {
		t.Fatalf("path=%q, key=%q", gotPath, gotKey)
	}
	if !strings.Contains(gotBody, "Столица Франции?") || !strings.Contains(gotBody, "Париж") {
		t.Fatalf("в запросе нет исходных данных: %s", gotBody)
	}
	if !strings.Contains(gotBody, "не длиннее 35 символов") {
		t.Fatalf("в запросе нет предела длины ответа: %s", gotBody)
	}
	var payload map[string]any
	if err := json.Unmarshal([]byte(gotBody), &payload); err != nil {
		t.Fatal(err)
	}
	generation, ok := payload["generationConfig"].(map[string]any)
	if !ok || generation["responseMimeType"] != "application/json" {
		t.Fatalf("generationConfig: %v", payload["generationConfig"])
	}
	thinking, ok := generation["thinkingConfig"].(map[string]any)
	if !ok || thinking["thinkingLevel"] != "HIGH" {
		t.Fatalf("thinkingConfig: %v", generation["thinkingConfig"])
	}
}

func TestGeminiUsesProxyURLTemplate(t *testing.T) {
	var gotPath, gotQueryKey, gotHeaderKey, gotOther string
	var absoluteURI bool
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotQueryKey = r.URL.Query().Get("key")
		gotOther = r.URL.Query().Get("alt")
		gotHeaderKey = r.Header.Get("x-goog-api-key")
		absoluteURI = r.URL.IsAbs()
		w.Header().Set("Content-Type", "application/json")
		io.WriteString(w, `{"candidates":[{"content":{"parts":[{"text":"[\"Лондон\",\"Берлин\",\"Мадрид\"]"}]}}]}`)
	}))
	defer worker.Close()

	tmpl := worker.URL + "/v1beta/models/[Название модели]:generateContent?alt=json&key=[API KEY]"
	g, err := newGemini("", "test-key", tmpl)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := g.generateWrongAnswers(context.Background(), "Столица Франции?", "Париж", 35); err != nil {
		t.Fatal(err)
	}
	if absoluteURI {
		t.Fatal("шаблон — адрес запроса, а не прокси для CONNECT")
	}
	if gotPath != "/v1beta/models/gemini-4-hydrogen:generateContent" {
		t.Fatalf("path = %q", gotPath)
	}
	if gotQueryKey != "test-key" || gotHeaderKey != "" || gotOther != "json" {
		t.Fatalf("key в адресе = %q, в заголовке = %q, alt = %q", gotQueryKey, gotHeaderKey, gotOther)
	}

	// Без key= в шаблоне ключ идёт в заголовке.
	g, err = newGemini("", "test-key", worker.URL+"/v1beta/models/MODEL:generateContent")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := g.generateWrongAnswers(context.Background(), "Столица Франции?", "Париж", 35); err != nil {
		t.Fatal(err)
	}
	if gotQueryKey != "" || gotHeaderKey != "test-key" {
		t.Fatalf("key в адресе = %q, в заголовке = %q", gotQueryKey, gotHeaderKey)
	}
}

func TestGeminiErrorHidesKey(t *testing.T) {
	closed := httptest.NewServer(http.NotFoundHandler())
	closed.Close()
	g, err := newGemini("", "secret-key", closed.URL+"/v1beta/models/[M]:generateContent?key=[K]")
	if err != nil {
		t.Fatal(err)
	}
	_, err = g.generateWrongAnswers(context.Background(), "Вопрос", "Ответ", 0)
	if err == nil || strings.Contains(err.Error(), "secret-key") {
		t.Fatalf("error = %v", err)
	}
}

func TestNewGeminiRejectsProxyWithPath(t *testing.T) {
	for _, proxy := range []string{
		"https://proxy.example/v1beta",
		"https://proxy.example/?key=x",
		"ftp://proxy.example:21",
	} {
		if _, err := newGemini("", "key", proxy); err == nil {
			t.Errorf("%q: ожидали ошибку", proxy)
		}
	}
	if _, err := newGemini("https://base.example", "key", "https://p.example/v1beta/models/m:generateContent"); err == nil {
		t.Error("GEMINI_BASE_URL вместе с шаблоном: ожидали ошибку")
	}
}

func TestParseWrongAnswers(t *testing.T) {
	valid := []string{
		`["Лондон","Берлин","Мадрид"]`,
		"```json\n[\"Лондон\",\"Берлин\",\"Мадрид\"]\n```",
		`{"answers":["Лондон","Берлин","Мадрид"]}`,
	}
	for _, text := range valid {
		answers, err := parseWrongAnswers(text, "Париж")
		if err != nil || len(answers) != 3 {
			t.Errorf("%q: %v, %v", text, answers, err)
		}
	}
	invalid := []string{
		`не JSON`,
		`["Лондон","Берлин"]`,
		`["Лондон","Берлин",""]`,
		`["Лондон","Берлин"," берлин "]`,
		`["Лондон","Берлин","Париж"]`,
	}
	for _, text := range invalid {
		if answers, err := parseWrongAnswers(text, "Париж"); err == nil {
			t.Errorf("%q: ожидали ошибку, получили %v", text, answers)
		}
	}
}

func TestGeminiHTTPError(t *testing.T) {
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
		io.WriteString(w, `{"error":{"message":"quota exceeded"}}`)
	}))
	defer proxy.Close()
	g, err := newGemini("http://gemini.invalid", "key", proxy.URL)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := g.generateWrongAnswers(context.Background(), "Вопрос", "Ответ", 0); err == nil || !strings.Contains(err.Error(), "quota exceeded") {
		t.Fatalf("error = %v", err)
	}
}
