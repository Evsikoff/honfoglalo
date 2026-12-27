package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// supabase вызывает функции схемы banquiz через REST API Supabase (PostgREST):
// POST {SUPABASE_URL}/rest/v1/rpc/<функция> с аргументами в JSON.
// Для этого схема banquiz должна быть в списке Exposed schemas (настройки Data API).
type supabase struct {
	base   string // https://<проект>.supabase.co/rest/v1
	key    string // service_role (секретный) ключ
	schema string
	client *http.Client
}

func newSupabase(url, key string) (*supabase, error) {
	if url == "" || key == "" {
		return nil, errors.New("не заданы SUPABASE_URL и SUPABASE_SERVICE_KEY")
	}
	base := strings.TrimRight(url, "/")
	if !strings.HasSuffix(base, "/rest/v1") {
		base += "/rest/v1"
	}
	return &supabase{
		base:   base,
		key:    key,
		schema: "banquiz",
		client: &http.Client{Timeout: 15 * time.Second, Transport: supabaseTransport()},
	}, nil
}

// supabaseTransport открывает новое соединение на каждый запрос: на некоторых
// локальных сетях длинное соединение к Cloudflare обрывается после ~20 КБ.
func supabaseTransport() *http.Transport {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.DisableKeepAlives = true
	return transport
}

// dbError — ошибка, которую вернула база: код SQLSTATE и текст (у наших функций он для людей).
type dbError struct {
	Code    string  `json:"code"`
	Message string  `json:"message"`
	Details *string `json:"details"`
	Hint    *string `json:"hint"`
	Status  int     `json:"-"`
}

func (e *dbError) Error() string {
	return fmt.Sprintf("база: %s (%s, HTTP %d)", e.Message, e.Code, e.Status)
}

// isJWT: старые ключи Supabase (anon, service_role) — это JWT, их передают и в apikey, и в
// Authorization. Новые секретные ключи (sb_secret_...) — не JWT: только в apikey.
func isJWT(key string) bool {
	return strings.HasPrefix(key, "eyJ") && strings.Count(key, ".") == 2
}

// configValue читает значение настройки из таблицы banquiz.config.
func (s *supabase) configValue(ctx context.Context, key string) (string, error) {
	var rows []struct {
		Value string `json:"value"`
	}
	path := "config?select=value&key=eq." + url.QueryEscape(key)
	data, err := s.request(ctx, http.MethodGet, path, nil, "")
	if err != nil {
		return "", err
	}
	if err := json.Unmarshal(data, &rows); err != nil {
		return "", fmt.Errorf("supabase config: неожиданный ответ: %.300s", data)
	}
	if len(rows) != 1 {
		return "", errors.New("настройка не найдена")
	}
	return rows[0].Value, nil
}

// rpc вызывает функцию и возвращает её ответ как есть (JSON-массив строк результата).
func (s *supabase) rpc(ctx context.Context, fn string, args any) (json.RawMessage, error) {
	if fn == "editor_list_questions" {
		return s.allEditorQuestions(ctx, args)
	}
	body, err := json.Marshal(args)
	if err != nil {
		return nil, err
	}
	return s.request(ctx, http.MethodPost, "rpc/"+fn, body, "")
}

// allEditorQuestions заменяет editor_list_questions: та отдаёт все вопросы одним
// ответом, который в локальной сети может оборваться. Право проверяем через
// editor_get_limits, а сами вопросы читаем по страницам, как editor_list_questions
// (по убыванию id, включая неактивные).
func (s *supabase) allEditorQuestions(ctx context.Context, args any) (json.RawMessage, error) {
	raw, err := json.Marshal(args)
	if err != nil {
		return nil, err
	}
	var in struct {
		DeviceID string `json:"device_id"`
	}
	if err := json.Unmarshal(raw, &in); err != nil {
		return nil, err
	}
	if _, err := s.rpc(ctx, "editor_get_limits", map[string]any{"device_id": in.DeviceID}); err != nil {
		return nil, err
	}
	all := []json.RawMessage{}
	path := fmt.Sprintf("editor_questions?select=*&order=id.desc&limit=%d", maxQuestionPage)
	for {
		data, err := s.request(ctx, http.MethodGet, path, nil, "")
		if err != nil {
			return nil, err
		}
		var rows []json.RawMessage
		if err := json.Unmarshal(data, &rows); err != nil {
			return nil, fmt.Errorf("supabase editor_questions: неожиданный ответ: %.300s", data)
		}
		if len(rows) == 0 {
			break
		}
		all = append(all, rows...)
		if len(rows) < maxQuestionPage {
			break
		}
		var last struct {
			ID int64 `json:"id"`
		}
		if err := json.Unmarshal(rows[len(rows)-1], &last); err != nil || last.ID <= 0 {
			return nil, fmt.Errorf("supabase editor_questions: неожиданный id: %.300s", rows[len(rows)-1])
		}
		path = fmt.Sprintf("editor_questions?select=*&order=id.desc&id=lt.%d&limit=%d", last.ID, maxQuestionPage)
	}
	return json.Marshal(all)
}

// request отправляет запрос к REST API. path — «rpc/<функция>» или «<таблица>?<условия>»,
// prefer — заголовок Prefer (пусто — без него). Ответ может быть пустым (Prefer: return=minimal).
func (s *supabase) request(ctx context.Context, method, path string, body []byte, prefer string) (json.RawMessage, error) {
	name, _, _ := strings.Cut(path, "?") // для текста ошибок
	req, err := http.NewRequestWithContext(ctx, method, s.base+"/"+path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	if prefer != "" {
		req.Header.Set("Prefer", prefer)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Profile", s.schema)
	req.Header.Set("Accept-Profile", s.schema)
	req.Header.Set("apikey", s.key)
	if isJWT(s.key) {
		req.Header.Set("Authorization", "Bearer "+s.key)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("supabase %s: %w", name, err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 32<<20))
	if err != nil {
		return nil, fmt.Errorf("supabase %s: %w", name, err)
	}
	if resp.StatusCode >= 300 {
		var e dbError
		if json.Unmarshal(data, &e) == nil && e.Code != "" {
			e.Status = resp.StatusCode
			return nil, &e
		}
		// Прокси может вернуть 502/503 без JSON. Сохраняем статус для повторов чтения.
		return nil, &dbError{Status: resp.StatusCode, Code: "HTTP", Message: fmt.Sprintf("supabase %s: %.300s", name, data)}
	}
	return data, nil
}
