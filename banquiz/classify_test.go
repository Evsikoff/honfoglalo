package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

// ---------------------------------------------------------------- решение ИИ

func testClassifyInput() classifyInput {
	return classifyInput{
		Question:    classifyQuestion{Text: "Что такое LAN?"},
		Specialties: []specialtyRow{{ID: 8, Name: "Тестировщик"}},
		Topics: []classifyTopic{
			{ID: 1, Name: "IT", Subtopics: []classifySubtopic{{ID: 10, Name: "Сети"}, {ID: 11, Name: "Учёт"}}},
			{ID: 2, Name: "Банк", Subtopics: []classifySubtopic{}},
		},
	}
}

func TestClassifyDecisionNormalize(t *testing.T) {
	cases := []struct {
		name, reply string
		ids         []int64
		created     []newSubtopic
		err         string
	}{
		{"не нужна", `{"needs_subtopic":false}`, nil, nil, ""},
		{"существующие без повторов", `{"needs_subtopic":true,"existing_subtopic_ids":[11,10,11]}`, []int64{11, 10}, nil, ""},
		{"новая", `{"needs_subtopic":true,"new_subtopics":[{"topic_id":2,"name":"  Ценные   бумаги ","description":" акции "}]}`,
			nil, []newSubtopic{{TopicID: 2, Name: "Ценные бумаги", Description: "акции"}}, ""},
		{"подошла существующая — новая не создаётся", `{"needs_subtopic":true,"existing_subtopic_ids":[10],"new_subtopics":[{"topic_id":2,"name":"X"}]}`, []int64{10}, nil, ""},
		{"новая уже есть под тем же названием", `{"needs_subtopic":true,"new_subtopics":[{"topic_id":1,"name":"учет"},{"topic_id":2,"name":"X"}]}`, []int64{11}, nil, ""},
		{"две одинаковые новые", `{"needs_subtopic":true,"new_subtopics":[{"topic_id":2,"name":"РЕПО"},{"topic_id":2,"name":"репо"}]}`, nil, []newSubtopic{{TopicID: 2, Name: "РЕПО"}}, ""},
		{"нет решения", `{}`, nil, nil, "не сказал"},
		{"не нужна, но указана", `{"needs_subtopic":false,"existing_subtopic_ids":[10]}`, nil, nil, "противоречит"},
		{"нужна, но не указана", `{"needs_subtopic":true}`, nil, nil, "не указал"},
		{"чужая подтема", `{"needs_subtopic":true,"existing_subtopic_ids":[99]}`, nil, nil, "99"},
		{"чужая тема", `{"needs_subtopic":true,"new_subtopics":[{"topic_id":3,"name":"X"}]}`, nil, nil, "темы 3"},
		{"без названия", `{"needs_subtopic":true,"new_subtopics":[{"topic_id":1,"name":" "}]}`, nil, nil, "без названия"},
		{"длинное название", `{"needs_subtopic":true,"new_subtopics":[{"topic_id":1,"name":"` + strings.Repeat("я", 61) + `"}]}`, nil, nil, "длинное"},
		{"слишком много", `{"needs_subtopic":true,"new_subtopics":[{"topic_id":1,"name":"А"},{"topic_id":1,"name":"Б"},{"topic_id":1,"name":"В"}]}`, nil, nil, "3 новых"},
	}
	for _, c := range cases {
		var d classifyDecision
		if err := json.Unmarshal([]byte(c.reply), &d); err != nil {
			t.Fatal(c.name, err)
		}
		err := d.normalize(testClassifyInput())
		if c.err != "" {
			if err == nil || !strings.Contains(err.Error(), c.err) {
				t.Errorf("%s: ошибка %v, ждали «%s»", c.name, err, c.err)
			}
			continue
		}
		if err != nil || !slices.Equal(d.ExistingIDs, c.ids) || !reflect.DeepEqual(d.New, c.created) {
			t.Errorf("%s: %v %v, %v", c.name, d.ExistingIDs, d.New, err)
		}
	}
}

func TestGeminiClassify(t *testing.T) {
	var body map[string]any
	var prompt string
	reply := "```json\\n{\\\"reason\\\":\\\"про сети\\\",\\\"needs_subtopic\\\":true,\\\"existing_subtopic_ids\\\":[10],\\\"new_subtopics\\\":[]}\\n```"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body = nil
		json.NewDecoder(r.Body).Decode(&body)
		prompt = body["contents"].([]any)[0].(map[string]any)["parts"].([]any)[0].(map[string]any)["text"].(string)
		io.WriteString(w, `{"candidates":[{"content":{"parts":[{"thought":true,"text":"думаю"},{"text":"`+reply+`"}]}}]}`)
	}))
	defer srv.Close()
	g, err := newGemini("", "k", srv.URL+"/v1beta/models/M:generateContent?key=K")
	if err != nil {
		t.Fatal(err)
	}
	d, err := g.classify(context.Background(), testClassifyInput())
	if err != nil || d.Reason != "про сети" || !slices.Equal(d.ExistingIDs, []int64{10}) {
		t.Fatalf("%+v, %v", d, err)
	}
	if !strings.Contains(prompt, `"text":"Что такое LAN?"`) || !strings.Contains(prompt, `{"id":10,"name":"Сети"}`) {
		t.Errorf("в запросе нет вопроса или подтем: %s", prompt)
	}
	if gen := body["generationConfig"].(map[string]any); gen["responseSchema"] == nil || gen["responseMimeType"] != "application/json" {
		t.Errorf("generationConfig: %v", gen)
	}

	if !strings.Contains(prompt, `"specialties":[{"id":8,"name":"Тестировщик"}]`) {
		t.Errorf("в запросе нет справочника специальностей: %s", prompt)
	}
	reply = `{\"needs_subtopic\":true,\"new_subtopics\":[{\"topic_id\":1,\"name\":\"Тестирование\",\"specialty_ids\":[8]}]}`
	d, err = g.classify(context.Background(), testClassifyInput())
	if err != nil || len(d.New) != 1 || !slices.Equal(d.New[0].SpecialtyIDs, []int64{8}) {
		t.Fatalf("специальности из ответа Gemini: %+v, %v", d, err)
	}
	reply = `[1]`
	if _, err := g.classify(context.Background(), testClassifyInput()); err == nil {
		t.Error("негодный ответ должен быть ошибкой")
	}
}

// ---------------------------------------------------------------- прогон

type fakeClassifyDB struct {
	topics       []topicRow
	subtopics    []subtopicRow
	questions    []questionRow
	linkErr      error
	writes       int
	specialties  []specialtyRow
	assignments  map[int64][]specialtyRow
	specialtyErr error
}

func (f *fakeClassifyDB) listSpecialties(context.Context) ([]specialtyRow, error) {
	return f.specialties, nil
}

func (f *fakeClassifyDB) linkSpecialties(_ context.Context, id int64, rows []specialtyRow) error {
	f.writes++
	f.assignments[id] = rows
	return f.specialtyErr
}

func (f *fakeClassifyDB) listTopics(context.Context) ([]topicRow, error) { return f.topics, nil }

func (f *fakeClassifyDB) listSubtopics(_ context.Context, ids []int64) ([]subtopicRow, error) {
	var out []subtopicRow
	for _, s := range f.subtopics {
		if slices.Contains(ids, s.TopicID) {
			out = append(out, s)
		}
	}
	return out, nil
}

func (f *fakeClassifyDB) listQuestions(context.Context) ([]questionRow, error) {
	return slices.Clone(f.questions), nil
}

func (f *fakeClassifyDB) getQuestion(_ context.Context, id int64) (*questionRow, error) {
	for _, q := range f.questions {
		if q.ID == id {
			return &q, nil
		}
	}
	return nil, nil
}

func (f *fakeClassifyDB) createSubtopic(_ context.Context, topicID int64, name, description string) (subtopicRow, bool, error) {
	f.writes++
	for _, s := range f.subtopics {
		if s.TopicID == topicID && s.Name == name {
			return s, false, nil
		}
	}
	s := subtopicRow{ID: int64(100 + len(f.subtopics)), TopicID: topicID, Name: name, Description: &description}
	f.subtopics = append(f.subtopics, s)
	return s, true, nil
}

func (f *fakeClassifyDB) linkSubtopics(_ context.Context, id int64, subs []subtopicRow) error {
	f.writes++
	if f.linkErr != nil {
		return f.linkErr
	}
	for i := range f.questions {
		if f.questions[i].ID == id {
			for _, s := range subs {
				f.questions[i].SubtopicIDs = append(f.questions[i].SubtopicIDs, s.ID)
			}
		}
	}
	return nil
}

// fakeAI отвечает функцией и запоминает, о чём спрашивали.
type fakeAI struct {
	asked []classifyInput
	reply func(in classifyInput) (classifyDecision, error)
}

func (f *fakeAI) classify(_ context.Context, in classifyInput) (classifyDecision, error) {
	f.asked = append(f.asked, in)
	return f.reply(in)
}

func yes() *bool { v := true; return &v }
func no() *bool  { v := false; return &v }

func newTestClassifier(t *testing.T, reply func(classifyInput) (classifyDecision, error)) (*classifier, *fakeClassifyDB, *fakeAI, *strings.Builder) {
	t.Helper()
	db := &fakeClassifyDB{
		specialties: []specialtyRow{{ID: 8, Name: "Системный аналитик"}, {ID: 15, Name: "Владелец продукта"}},
		assignments: map[int64][]specialtyRow{},
		topics:      []topicRow{{ID: 1, Name: "IT"}, {ID: 2, Name: "Банк"}},
		subtopics:   []subtopicRow{{ID: 10, TopicID: 1, Name: "Сети"}},
		questions: []questionRow{
			{ID: 1, Text: "Общий", TopicIDs: []int64{1}},
			{ID: 2, Text: "Про сети", TopicIDs: []int64{1, 2}},
			{ID: 3, Text: "Про РЕПО", TopicIDs: []int64{2}},
			{ID: 4, Text: "Ещё про РЕПО", TopicIDs: []int64{2}},
			{ID: 5, Text: "Уже с подтемой", TopicIDs: []int64{1}, SubtopicIDs: []int64{10}},
			{ID: 6, Text: "Без темы"},
		},
	}
	ai := &fakeAI{reply: reply}
	out := &strings.Builder{}
	c := &classifier{db: db, ai: ai, out: out, journal: filepath.Join(t.TempDir(), "journal.jsonl"),
		sleep: func(context.Context, time.Duration) error { return nil }}
	return c, db, ai, out
}

// решает так же, как просят ИИ: общий — не нужна, сети — есть, РЕПО — есть или новая
func sensibleReply(in classifyInput) (classifyDecision, error) {
	switch {
	case in.Question.Text == "Общий":
		return classifyDecision{Reason: "общий вопрос", NeedSubtopic: no()}, nil
	case in.Question.Text == "Про сети":
		return classifyDecision{NeedSubtopic: yes(), ExistingIDs: []int64{10}}, nil
	}
	for _, s := range in.Topics[0].Subtopics {
		if s.Name == "РЕПО" {
			return classifyDecision{NeedSubtopic: yes(), ExistingIDs: []int64{s.ID}}, nil
		}
	}
	return classifyDecision{NeedSubtopic: yes(), New: []newSubtopic{{TopicID: 2, Name: "РЕПО", Description: "сделки", SpecialtyIDs: []int64{15, 8, 15, 99}}}}, nil
}

func linked(db *fakeClassifyDB) map[int64][]int64 {
	out := map[int64][]int64{}
	for _, q := range db.questions {
		if len(q.SubtopicIDs) > 0 {
			out[q.ID] = q.SubtopicIDs
		}
	}
	return out
}

func TestClassifyRun(t *testing.T) {
	c, db, ai, out := newTestClassifier(t, sensibleReply)
	if err := c.run(context.Background()); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	// подтему, созданную для вопроса 3, вопрос 4 видит и берёт, а не создаёт заново
	if got, want := linked(db), (map[int64][]int64{2: {10}, 3: {101}, 4: {101}, 5: {10}}); !reflect.DeepEqual(got, want) {
		t.Fatalf("привязано %v, ждали %v\n%s", got, want, out)
	}
	if len(ai.asked) != 4 || len(db.subtopics) != 2 {
		t.Fatalf("вопросов к ИИ %d, подтем %d", len(ai.asked), len(db.subtopics))
	}
	if !slices.Equal(ai.asked[2].Specialties, db.specialties) || len(db.assignments) != 1 || !slices.Equal(db.assignments[101], db.specialties) {
		t.Fatalf("справочник или назначения: %+v, %+v", ai.asked[2].Specialties, db.assignments)
	}
	done, err := readJournal(c.journal)
	if err != nil || !slices.Equal(done[3].Subtopics[0].Specialties, db.specialties) || len(done[4].Subtopics[0].Specialties) != 0 {
		t.Fatalf("журнал специальностей: %+v, %v", done, err)
	}
	if in := ai.asked[1]; len(in.Topics) != 2 || in.Topics[0].Subtopics[0].Name != "Сети" || in.Topics[1].Subtopics == nil {
		t.Errorf("ИИ не видит темы и подтемы: %+v", in)
	}

	// второй запуск: общий вопрос записан в журнал и больше не уходит в ИИ
	again := &classifier{db: db, ai: ai, out: out, journal: c.journal, sleep: c.sleep}
	if err := again.run(context.Background()); err != nil || len(ai.asked) != 4 {
		t.Fatalf("второй запуск: %v, вопросов к ИИ %d", err, len(ai.asked))
	}
	// у вопроса поменяли текст — старое решение не действует
	db.questions[0].Text = "Про сети"
	again = &classifier{db: db, ai: ai, out: out, journal: c.journal, sleep: c.sleep}
	if err := again.run(context.Background()); err != nil || len(ai.asked) != 5 || !slices.Equal(db.questions[0].SubtopicIDs, []int64{10}) {
		t.Fatalf("после правки: %v, вопросов к ИИ %d, подтемы %v", err, len(ai.asked), db.questions[0].SubtopicIDs)
	}
}

func TestClassifyOptionalSpecialties(t *testing.T) {
	c, db, _, _ := newTestClassifier(t, func(classifyInput) (classifyDecision, error) {
		return classifyDecision{NeedSubtopic: yes(), New: []newSubtopic{
			{TopicID: 1, Name: "История вычислений", SpecialtyIDs: []int64{}},
			{TopicID: 1, Name: "Устройства", SpecialtyIDs: []int64{999}},
		}}, nil
	})
	c.limit = 1
	if err := c.run(context.Background()); err != nil || len(db.assignments) != 0 || !slices.Equal(db.questions[0].SubtopicIDs, []int64{101, 102}) {
		t.Fatalf("подтемы без специальностей: %v, %v, %v", db.assignments, linked(db), err)
	}
}

func TestClassifyConcurrentCreation(t *testing.T) {
	c, db, ai, _ := newTestClassifier(t, sensibleReply)
	db.questions = db.questions[2:3]
	ai.reply = func(in classifyInput) (classifyDecision, error) {
		db.subtopics = append(db.subtopics, subtopicRow{ID: 41, TopicID: 2, Name: "РЕПО"})
		return sensibleReply(in)
	}
	if err := c.run(context.Background()); err != nil || len(db.assignments) != 0 || c.stats.created != 0 || !slices.Equal(db.questions[0].SubtopicIDs, []int64{41}) {
		t.Fatalf("подтема из редактора: %v, %v, %v", db.assignments, linked(db), err)
	}
}

func TestClassifySpecialtyWriteError(t *testing.T) {
	c, db, _, out := newTestClassifier(t, sensibleReply)
	db.specialtyErr = errors.New("сбой")
	if err := c.run(context.Background()); err != nil || !strings.Contains(out.String(), "не удалось записать специальности") {
		t.Fatalf("%v\n%s", err, out)
	}
	done, err := readJournal(c.journal)
	if err != nil || !slices.Equal(db.questions[2].SubtopicIDs, []int64{101}) || len(done[3].Subtopics[0].Specialties) != 0 {
		t.Fatalf("ошибка назначения: %v, %v, %v", linked(db), done, err)
	}
}

func TestClassifyDryRunWritesNothing(t *testing.T) {
	c, db, ai, out := newTestClassifier(t, sensibleReply)
	c.dryRun = true
	if err := c.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(c.journal); db.writes != 0 || !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("записей в базу %d, журнал: %v", db.writes, err)
	}
	if !strings.Contains(out.String(), "специальность: Владелец продукта") {
		t.Errorf("не показано предложение ИИ: %s", out)
	}
	// новая подтема есть только в памяти, но следующий вопрос её видит — как в настоящем прогоне
	if len(ai.asked) != 4 || ai.asked[3].Topics[0].Subtopics[0].Name != "РЕПО" || strings.Count(out.String(), "НОВАЯ") != 1 {
		t.Errorf("пробный прогон отличается от настоящего:\n%s", out)
	}
}

func TestClassifyLimit(t *testing.T) {
	c, _, ai, _ := newTestClassifier(t, sensibleReply)
	c.limit = 1
	for want := 1; want <= 2; want++ {
		next := *c
		next.stats = classifyStats{}
		if err := next.run(context.Background()); err != nil || len(ai.asked) != want {
			t.Fatalf("%v, вопросов к ИИ %d, ждали %d", err, len(ai.asked), want)
		}
	}
	if ai.asked[1].Question.Text != "Про сети" {
		t.Errorf("второй запуск должен продолжить: %q", ai.asked[1].Question.Text)
	}
}

func TestClassifySkipsQuestionChangedMeanwhile(t *testing.T) {
	var db *fakeClassifyDB
	c, d, ai, _ := newTestClassifier(t, func(in classifyInput) (classifyDecision, error) {
		db.questions[1].SubtopicIDs = []int64{10} // пока ИИ думал над первым, второму выбрали подтему руками
		return sensibleReply(in)
	})
	db = d
	if err := c.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(ai.asked) != 3 || c.stats.changed != 1 {
		t.Errorf("вопросов к ИИ %d, изменившихся %d", len(ai.asked), c.stats.changed)
	}
}

func TestClassifyErrors(t *testing.T) {
	// временная ошибка проходит с повтором
	n := 0
	c, _, _, _ := newTestClassifier(t, func(in classifyInput) (classifyDecision, error) {
		if n++; n == 1 {
			return classifyDecision{}, &geminiHTTPError{Status: 429}
		}
		return sensibleReply(in)
	})
	if err := c.run(context.Background()); err != nil || c.stats.failed != 0 {
		t.Errorf("после повтора: %v, ошибок %d", err, c.stats.failed)
	}

	// неверный ключ: сразу стоп, без повторов и других вопросов
	c, _, ai, _ := newTestClassifier(t, func(classifyInput) (classifyDecision, error) {
		return classifyDecision{}, &geminiHTTPError{Status: 403, Message: "key"}
	})
	if err := c.run(context.Background()); err == nil || len(ai.asked) != 1 {
		t.Errorf("403: %v, запросов %d", err, len(ai.asked))
	}

	// ошибки не кончаются: повторы у каждого вопроса, стоп после трёх вопросов подряд
	c, _, ai, _ = newTestClassifier(t, func(classifyInput) (classifyDecision, error) {
		return classifyDecision{}, errors.New("нет связи")
	})
	if err := c.run(context.Background()); err == nil || len(ai.asked) != 3*(1+len(classifyRetryDelays)) {
		t.Errorf("нет связи: %v, запросов %d", err, len(ai.asked))
	}

	// не записалось в базу — нет и в журнале: вопрос пойдёт ещё раз
	c, db, _, _ := newTestClassifier(t, sensibleReply)
	db.linkErr = errors.New("сбой")
	if err := c.run(context.Background()); err == nil {
		t.Error("ошибка записи должна дойти до кода завершения")
	}
	done, err := readJournal(c.journal)
	if _, ok := done[1]; err != nil || len(done) != 1 || !ok {
		t.Errorf("в журнале только общий вопрос, а там %v, %v", done, err)
	}

	// Ctrl+C
	ctx, cancel := context.WithCancel(context.Background())
	c, _, ai, _ = newTestClassifier(t, func(classifyInput) (classifyDecision, error) {
		cancel()
		return classifyDecision{}, context.Canceled
	})
	if err := c.run(ctx); err == nil || !strings.Contains(err.Error(), "прервано") || len(ai.asked) != 1 || c.stats.failed != 0 {
		t.Errorf("Ctrl+C: %v, запросов %d", err, len(ai.asked))
	}
}

func TestReadJournalBroken(t *testing.T) {
	path := filepath.Join(t.TempDir(), "j.jsonl")
	os.WriteFile(path, []byte("{\"question_id\":1}\n\nобрывок\n"), 0o644)
	if _, err := readJournal(path); err == nil || !strings.Contains(err.Error(), "строка 3") {
		t.Errorf("err = %v", err)
	}
}

// ---------------------------------------------------------------- запросы к таблицам

func TestSupabaseTables(t *testing.T) {
	type req struct{ method, uri, prefer, profile, body string }
	var got []req
	var replies []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		got = append(got, req{r.Method, r.URL.RequestURI(), r.Header.Get("Prefer"), r.Header.Get("Accept-Profile") + "/" + r.Header.Get("Content-Profile"), string(b)})
		reply := replies[0]
		replies = replies[1:]
		if strings.HasPrefix(reply, `{"code"`) {
			w.WriteHeader(409)
		}
		io.WriteString(w, reply)
	}))
	defer srv.Close()
	s, _ := newSupabase(srv.URL, "sb_secret_x")
	ctx := context.Background()

	// постранично, до пустого ответа
	replies = []string{`[{"id":1,"topic_ids":[2],"subtopic_ids":[],"answer":8}]`, `[{"id":7,"topic_ids":[],"subtopic_ids":[3]}]`, `[]`}
	qs, err := s.listQuestions(ctx)
	if err != nil || len(qs) != 2 || qs[0].Answer.String() != "8" || qs[1].SubtopicIDs[0] != 3 {
		t.Fatalf("%+v, %v", qs, err)
	}
	if !strings.Contains(got[1].uri, "id=gt.1&") || !strings.Contains(got[2].uri, "id=gt.7&") || got[0].method != "GET" || got[0].profile != "banquiz/banquiz" {
		t.Errorf("запросы: %+v", got)
	}

	replies = []string{`[{"id":1,"name":"IT","description":null}]`, `[{"id":10,"topic_id":1,"name":"Сети","description":null}]`}
	topics, err := s.listTopics(ctx)
	subs, err2 := s.listSubtopics(ctx, []int64{1, 2})
	if err != nil || err2 != nil || len(topics) != 1 || len(subs) != 1 || !strings.HasSuffix(got[len(got)-1].uri, "topic_id=in.(1,2)") {
		t.Fatalf("%v %v %v %v", topics, subs, err, err2)
	}

	replies = []string{`[{"id":12,"topic_id":1,"name":"РЕПО","description":null}]`, ``}
	sub, created, err := s.createSubtopic(ctx, 1, "РЕПО", "")
	if r := got[len(got)-1]; err != nil || !created || sub.ID != 12 || r.method != "POST" || r.prefer != "return=representation" || r.body != `{"name":"РЕПО","topic_id":1}` {
		t.Fatalf("%+v %v %+v", sub, err, r)
	}
	if err := s.linkSubtopics(ctx, 5, []subtopicRow{sub}); err != nil {
		t.Fatal(err)
	}
	if r := got[len(got)-1]; r.uri != "/rest/v1/question_subtopics" || r.body != `[{"question_id":5,"subtopic_id":12,"topic_id":1}]` || !strings.Contains(r.prefer, "ignore-duplicates") {
		t.Errorf("привязка: %+v", r)
	}

	replies = []string{`[{"id":8,"name":"Тестировщик"},{"id":15,"name":"Системный аналитик"}]`, ``}
	specialties, err := s.listSpecialties(ctx)
	if err != nil || len(specialties) != 2 || got[len(got)-1].uri != "/rest/v1/specialties?select=id,name&order=id.asc" {
		t.Fatalf("справочник: %v, %v", specialties, err)
	}
	if err := s.linkSpecialties(ctx, sub.ID, specialties); err != nil {
		t.Fatal(err)
	}
	if r := got[len(got)-1]; r.method != "POST" || r.uri != "/rest/v1/subtopic_specialties" || r.body != `[{"specialty_id":8,"subtopic_id":12},{"specialty_id":15,"subtopic_id":12}]` || !strings.Contains(r.prefer, "ignore-duplicates") {
		t.Errorf("назначение специальностей: %+v", r)
	}

	// такую подтему только что добавили в редакторе
	replies = []string{`{"code":"23505","message":"duplicate"}`, `[{"id":10,"topic_id":1,"name":"Учёт","description":null}]`}
	if sub, created, err := s.createSubtopic(ctx, 1, "УЧЕТ", "x"); err != nil || created || sub.ID != 10 {
		t.Errorf("%+v, %v", sub, err)
	}

	// скрипты 008 и 009 не выполнены
	replies = []string{`{"code":"42703","message":"column editor_questions.subtopic_ids does not exist"}`}
	if _, err := s.listQuestions(ctx); err == nil || !strings.Contains(err.Error(), "009_subtopics_editor.sql") {
		t.Errorf("err = %v", err)
	}
}
