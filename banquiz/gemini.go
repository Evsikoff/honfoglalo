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
	"regexp"
	"strings"
	"time"
)

const (
	geminiModel          = "gemini-4-hydrogen"
	defaultGeminiBaseURL = "https://generativelanguage.googleapis.com"
)

// answerGenerator придумывает три неверных ответа; maxLen — сколько символов самое большее
// в каждом (0 — без предела).
type answerGenerator interface {
	generateWrongAnswers(ctx context.Context, question, correctAnswer string, maxLen int) ([]string, error)
}

// modelInPathRe находит в шаблоне адреса прокси часть «/models/<модель>:generateContent»;
// вместо модели там может стоять заглушка вроде «[Название модели]».
var modelInPathRe = regexp.MustCompile(`/models/[^/?#]*:generateContent`)

type gemini struct {
	endpoint *url.URL // адрес generateContent без ключа
	keyParam string   // параметр адреса для ключа; пусто — ключ передаётся в заголовке x-goog-api-key
	key      string
	client   *http.Client
}

func newGeminiFromEnv(envValues map[string]string) (*gemini, error) {
	key := firstConfigValue(envValues, "GEMINI_API_KEY", "GEMINI_KEY", "GOOGLE_API_KEY", "AI_API_KEY")
	proxy := firstConfigValue(envValues,
		"GEMINI_PROXY_URL", "GEMINI_PROXY", "PROXY_URL", "PROXY",
		"HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy",
	)
	base := firstConfigValue(envValues, "GEMINI_BASE_URL", "GEMINI_API_URL")
	if key == "" {
		return nil, errors.New("не задан GEMINI_API_KEY")
	}
	if proxy == "" {
		return nil, errors.New("не задан GEMINI_PROXY_URL или HTTPS_PROXY")
	}
	return newGemini(base, key, proxy)
}

// firstConfigValue ищет настройку Gemini сначала в .env, потом в окружении процесса.
// У .env приоритет: иначе системный HTTPS_PROXY подменил бы прокси, заданный для Gemini.
func firstConfigValue(envValues map[string]string, names ...string) string {
	for _, name := range names {
		for key, value := range envValues {
			if strings.EqualFold(key, name) && value != "" {
				return value
			}
		}
	}
	return firstEnv(names...)
}

// newGemini принимает прокси в одном из двух видов:
//   - обычный прокси (http://host:port, socks5://host:port): запросы к base идут через него;
//   - шаблон адреса обратного прокси, который сам пересылает запросы в Gemini API (например,
//     Cloudflare Worker): https://<прокси>/v1beta/models/[Название модели]:generateContent?key=[API KEY].
//     Модель и ключ подставляются в шаблон, запрос идёт прямо на этот адрес.
func newGemini(base, key, proxy string) (*gemini, error) {
	proxy = strings.TrimSpace(proxy)
	transport := http.DefaultTransport.(*http.Transport).Clone()
	g := &gemini{key: key, client: &http.Client{Timeout: 180 * time.Second, Transport: transport}}

	if modelInPathRe.MatchString(proxy) {
		if strings.TrimSpace(base) != "" {
			return nil, errors.New("GEMINI_BASE_URL не задаётся вместе с шаблоном адреса прокси Gemini")
		}
		endpoint, err := url.Parse(modelInPathRe.ReplaceAllLiteralString(proxy,
			"/models/"+url.PathEscape(geminiModel)+":generateContent"))
		if err != nil || endpoint.Host == "" || (endpoint.Scheme != "http" && endpoint.Scheme != "https") {
			return nil, errors.New("некорректный шаблон адреса прокси Gemini")
		}
		query := endpoint.Query()
		if query.Has("key") {
			g.keyParam = "key"
			query.Del("key")
		}
		endpoint.RawQuery = query.Encode()
		endpoint.Fragment = ""
		g.endpoint = endpoint
		// Прокси здесь сам адрес запроса: системный прокси для него не нужен.
		transport.Proxy = nil
		return g, nil
	}

	if base == "" {
		base = defaultGeminiBaseURL
	}
	baseURL, err := url.Parse(strings.TrimSpace(base))
	if err != nil || baseURL.Host == "" || (baseURL.Scheme != "http" && baseURL.Scheme != "https") {
		return nil, errors.New("некорректный GEMINI_BASE_URL")
	}
	if baseURL.RawQuery != "" || baseURL.Fragment != "" {
		return nil, errors.New("GEMINI_BASE_URL не должен содержать параметры или фрагмент")
	}
	if !strings.Contains(proxy, "://") {
		proxy = "http://" + proxy
	}
	proxyURL, err := url.Parse(proxy)
	if err != nil || proxyURL.Host == "" {
		return nil, errors.New("некорректный адрес прокси Gemini")
	}
	if strings.Trim(proxyURL.Path, "/") != "" || proxyURL.RawQuery != "" {
		return nil, errors.New("адрес прокси Gemini должен быть вида http://host:port " +
			"или шаблоном https://<прокси>/v1beta/models/[Название модели]:generateContent?key=[API KEY]")
	}
	switch proxyURL.Scheme {
	case "http", "https", "socks5", "socks5h":
	default:
		return nil, fmt.Errorf("неподдерживаемый протокол прокси Gemini: %s", proxyURL.Scheme)
	}
	transport.Proxy = http.ProxyURL(proxyURL)
	g.endpoint, err = url.Parse(strings.TrimRight(baseURL.String(), "/") +
		"/v1beta/models/" + url.PathEscape(geminiModel) + ":generateContent")
	if err != nil {
		return nil, errors.New("некорректный GEMINI_BASE_URL")
	}
	return g, nil
}

func (g *gemini) generateWrongAnswers(ctx context.Context, question, correctAnswer string, maxLen int) ([]string, error) {
	input, _ := json.Marshal(struct {
		Question      string `json:"question"`
		CorrectAnswer string `json:"correct_answer"`
	}{Question: question, CorrectAnswer: correctAnswer})
	lengthRule := ""
	if maxLen > 0 {
		lengthRule = fmt.Sprintf("- каждый вариант не длиннее %d символов, считая пробелы;\n", maxLen)
	}
	prompt := `Ты помогаешь редактору викторины. Придумай ровно три разных неверных варианта ответа на вопрос на языке вопроса.

Требования к вариантам:
- они должны быть однозначно неправильными, но правдоподобными;
- тип, формат, стиль и примерная длина должны соответствовать правильному ответу;
` + lengthRule + `- нельзя использовать правильный ответ, его синонимы или другие формулировки того же ответа;
- варианты не должны повторяться;
- не добавляй нумерацию, пояснения или другой текст.

Верни только JSON-массив ровно из трёх строк. Вопрос и правильный ответ переданы ниже в JSON:
` + string(input)
	text, err := g.generateJSON(ctx, prompt, nil)
	if err != nil {
		return nil, err
	}
	return parseWrongAnswers(text, correctAnswer)
}

// geminiHTTPError — Gemini API (или прокси перед ним) ответил ошибкой.
type geminiHTTPError struct {
	Status  int
	Message string
}

func (e *geminiHTTPError) Error() string {
	if e.Message == "" {
		return fmt.Sprintf("Gemini API: HTTP %d", e.Status)
	}
	return fmt.Sprintf("Gemini API: HTTP %d: %.300s", e.Status, e.Message)
}

// generateJSON отправляет один запрос и возвращает текст ответа, который должен быть JSON.
// schema — схема ответа (responseSchema Gemini API) или nil.
func (g *gemini) generateJSON(ctx context.Context, prompt string, schema map[string]any) (string, error) {
	generation := map[string]any{
		"responseMimeType": "application/json",
		"maxOutputTokens":  8192,
		"thinkingConfig": map[string]string{
			"thinkingLevel": "HIGH",
		},
	}
	if schema != nil {
		generation["responseSchema"] = schema
	}
	payload := map[string]any{
		"contents": []any{map[string]any{
			"role":  "user",
			"parts": []any{map[string]string{"text": prompt}},
		}},
		"generationConfig": generation,
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	endpoint := *g.endpoint
	if g.keyParam != "" {
		query := endpoint.Query()
		query.Set(g.keyParam, g.key)
		endpoint.RawQuery = query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint.String(), bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	if g.keyParam == "" {
		req.Header.Set("x-goog-api-key", g.key)
	}

	resp, err := g.client.Do(req)
	if err != nil {
		// В тексте url.Error есть адрес запроса, а в нём может быть ключ: в журнал попадает только хост.
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			err = urlErr.Err
		}
		return "", fmt.Errorf("запрос к Gemini через %s: %w", g.endpoint.Host, err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return "", fmt.Errorf("чтение ответа Gemini: %w", err)
	}
	if resp.StatusCode >= 300 {
		var apiError struct {
			Error struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		json.Unmarshal(data, &apiError)
		return "", &geminiHTTPError{Status: resp.StatusCode, Message: strings.TrimSpace(apiError.Error.Message)}
	}

	var out struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text    string `json:"text"`
					Thought bool   `json:"thought"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
	}
	if err := json.Unmarshal(data, &out); err != nil {
		return "", errors.New("неожиданный ответ Gemini API")
	}
	for _, candidate := range out.Candidates {
		var parts []string
		for _, part := range candidate.Content.Parts {
			if !part.Thought && strings.TrimSpace(part.Text) != "" {
				parts = append(parts, part.Text)
			}
		}
		if len(parts) > 0 {
			return stripFence(strings.Join(parts, "\n")), nil
		}
	}
	return "", errors.New("Gemini не вернул текст ответа")
}

// stripFence убирает обёртку ```json … ```, в которую модель иногда заворачивает ответ.
func stripFence(text string) string {
	text = strings.TrimSpace(text)
	if strings.HasPrefix(text, "```") && strings.HasSuffix(text, "```") {
		lines := strings.Split(text, "\n")
		if len(lines) >= 3 {
			text = strings.Join(lines[1:len(lines)-1], "\n")
		}
	}
	return text
}

func parseWrongAnswers(text, correctAnswer string) ([]string, error) {
	text = stripFence(text)
	var answers []string
	if err := json.Unmarshal([]byte(text), &answers); err != nil {
		var object struct {
			Answers []string `json:"answers"`
		}
		if objectErr := json.Unmarshal([]byte(text), &object); objectErr != nil || object.Answers == nil {
			return nil, errors.New("Gemini вернул ответ не в виде JSON-массива")
		}
		answers = object.Answers
	}
	if len(answers) != 3 {
		return nil, fmt.Errorf("Gemini вернул %d вариантов вместо трёх", len(answers))
	}
	seen := map[string]bool{answerKey(correctAnswer): true}
	for i := range answers {
		answers[i] = strings.TrimSpace(answers[i])
		key := answerKey(answers[i])
		if key == "" {
			return nil, errors.New("Gemini вернул пустой вариант ответа")
		}
		if seen[key] {
			return nil, errors.New("Gemini вернул повторяющийся или правильный вариант ответа")
		}
		seen[key] = true
	}
	return answers, nil
}

func answerKey(s string) string {
	return strings.ToLower(strings.Join(strings.Fields(s), " "))
}
