package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"slices"
	"strings"
	"time"
)

// Разметка вопросов подтемами: go run ./banquiz subtopics
//
// Вопросы по одному уходят в Gemini вместе с темами и подтемами этих тем. Модель решает, нужна
// ли подтема; если нужна — выбирает из имеющихся, а когда ни одна не подходит — предлагает
// новую. Только для новых подтем модель может указать профильные специальности.
//
// Вопросы, у которых подтемы уже есть, и вопросы без тем пропускаются. Решения записываются в
// журнал: «подтема не нужна» по базе не видно, и без журнала такие вопросы уходили бы в Gemini
// при каждом запуске. Прерванный прогон продолжается с того же места.

const (
	classifyJournalFile = "banquiz-subtopics.jsonl"
	classifyMaxFailures = 3 // столько вопросов подряд не получилось — дело не в вопросах
)

// Паузы перед повторами запроса к Gemini.
var classifyRetryDelays = []time.Duration{5 * time.Second, 20 * time.Second, 60 * time.Second}

type classifyDB interface {
	listTopics(ctx context.Context) ([]topicRow, error)
	listSpecialties(ctx context.Context) ([]specialtyRow, error)
	listSubtopics(ctx context.Context, topicIDs []int64) ([]subtopicRow, error)
	listQuestions(ctx context.Context) ([]questionRow, error)
	getQuestion(ctx context.Context, id int64) (*questionRow, error)
	createSubtopic(ctx context.Context, topicID int64, name, description string) (subtopicRow, bool, error)
	linkSpecialties(ctx context.Context, subtopicID int64, specialties []specialtyRow) error
	linkSubtopics(ctx context.Context, questionID int64, subs []subtopicRow) error
}

type subtopicAI interface {
	classify(ctx context.Context, in classifyInput) (classifyDecision, error)
}

type classifier struct {
	db      classifyDB
	ai      subtopicAI
	out     io.Writer
	journal string // путь к журналу
	dryRun  bool   // ничего не записывать: ни в базу, ни в журнал
	limit   int    // сколько вопросов разобрать за запуск; 0 — все
	sleep   func(ctx context.Context, d time.Duration) error

	drafts []subtopicRow // новые подтемы пробного прогона: в базе их нет, id отрицательные
	stats  classifyStats
}

type classifyStats struct {
	total                    int // сколько вопросов ждало разбора, вместе с теми, что за пределом limit
	general, linked, changed int // разобраны: подтема не нужна, подтемы добавлены, вопрос изменился
	created, failed          int // новых подтем создано; вопросов с ошибкой
}

// journalEntry — строка журнала: что решено по вопросу. Если текст или темы вопроса с тех пор
// поменялись, решение устарело и вопрос разбирается снова.
type journalEntry struct {
	Time       time.Time         `json:"time"`
	QuestionID int64             `json:"question_id"`
	Text       string            `json:"text"`
	TopicIDs   []int64           `json:"topic_ids"`
	Reason     string            `json:"reason"`
	Subtopics  []journalSubtopic `json:"subtopics"` // пусто — подтема не нужна
}

type journalSubtopic struct {
	ID          int64          `json:"id"`
	Name        string         `json:"name"`
	IsNew       bool           `json:"new"`
	Specialties []specialtyRow `json:"specialties,omitempty"`
}

// subtopicsCommand разбирает аргументы и возвращает код завершения программы.
func subtopicsCommand(args []string) int {
	fs := flag.NewFlagSet("subtopics", flag.ContinueOnError)
	dryRun := fs.Bool("dry-run", false, "только показать решения: ничего не записывать ни в базу, ни в журнал")
	limit := fs.Int("limit", 0, "сколько вопросов разобрать за запуск (0 — все)")
	journal := fs.String("journal", classifyJournalFile, "файл журнала")
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	if fs.NArg() > 0 || *limit < 0 {
		fmt.Fprintln(os.Stderr, "Неверные аргументы. Справка: go run ./banquiz subtopics -h")
		return 2
	}

	fail := func(err error) int {
		fmt.Fprintln(os.Stderr, "Ошибка:", err)
		return 1
	}
	envValues, err := loadEnvFile(".env")
	if err != nil {
		return fail(fmt.Errorf("загрузка .env: %w", err))
	}
	db, err := newSupabase(os.Getenv("SUPABASE_URL"),
		firstEnv("SUPABASE_SERVICE_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY"))
	if err != nil {
		return fail(err)
	}
	ai, err := newGeminiFromEnv(envValues)
	if err != nil {
		return fail(err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	c := &classifier{db: db, ai: ai, out: os.Stdout, journal: *journal, dryRun: *dryRun, limit: *limit, sleep: sleepContext}
	if err := c.run(ctx); err != nil {
		return fail(err)
	}
	return 0
}

func sleepContext(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

func (c *classifier) printf(format string, args ...any) {
	fmt.Fprintf(c.out, format+"\n", args...)
}

func (c *classifier) run(ctx context.Context) error {
	done, err := readJournal(c.journal)
	if err != nil {
		return err
	}
	questions, err := c.db.listQuestions(ctx)
	if err != nil {
		return err
	}

	var queue []questionRow
	withSubtopics, noTopics, decided := 0, 0, 0
	for _, q := range questions {
		switch {
		case len(q.SubtopicIDs) > 0:
			withSubtopics++
		case len(q.TopicIDs) == 0:
			noTopics++
		case done[q.ID].matches(q):
			decided++
		default:
			queue = append(queue, q)
		}
	}
	c.printf("Вопросов в базе: %d. Пропускаем: с подтемами — %d, без тем — %d, решённые раньше (журнал) — %d.",
		len(questions), withSubtopics, noTopics, decided)
	c.stats.total = len(queue)
	if c.limit > 0 && len(queue) > c.limit {
		queue = queue[:c.limit]
	}
	c.printf("Ждут разбора: %d, сейчас разберём: %d.", c.stats.total, len(queue))
	if c.dryRun {
		c.printf("Пробный прогон: ни в базу, ни в журнал ничего не записываем.")
	}
	defer c.summary()
	if len(queue) == 0 {
		return nil
	}
	specialties, err := c.db.listSpecialties(ctx)
	if err != nil {
		c.printf("Предупреждение: справочник специальностей недоступен (%v). Продолжаем без назначения специальностей.", err)
		specialties = []specialtyRow{}
	}

	failures := 0
	for i, q := range queue {
		c.printf("\n[%d/%d] № %d: %s", i+1, len(queue), q.ID, q.Text)
		err := c.classifyOne(ctx, q.ID, specialties)
		if ctx.Err() != nil {
			return errors.New("прервано. Запустите снова, чтобы продолжить")
		}
		if err == nil {
			failures = 0
			continue
		}
		c.stats.failed++
		failures++
		c.printf("  ошибка: %v", err)
		var stop *stopError
		if errors.As(err, &stop) {
			return errors.New("продолжать нет смысла: такая же ошибка будет и у остальных вопросов")
		}
		if failures == classifyMaxFailures {
			return fmt.Errorf("не получилось %d вопроса подряд, останавливаемся", failures)
		}
	}
	if c.stats.failed > 0 {
		return errors.New("часть вопросов не разобрана: запустите снова, они пойдут ещё раз")
	}
	return nil
}

func (c *classifier) summary() {
	s := c.stats
	c.printf("\nИтог по вопросам: подтемы добавлены — %d, подтема не нужна — %d, изменились и пропущены — %d, с ошибкой — %d.",
		s.linked, s.general, s.changed, s.failed)
	c.printf("Новых подтем: %d.", s.created)
	if !c.dryRun {
		c.printf("Осталось разобрать вопросов: %d.", s.total-s.linked-s.general-s.changed)
	}
}

// stopError — ошибка, после которой нет смысла браться за следующий вопрос.
type stopError struct{ error }

func (e *stopError) Unwrap() error { return e.error }

func (c *classifier) classifyOne(ctx context.Context, id int64, specialties []specialtyRow) error {
	// Прогон долгий: за это время вопрос могли изменить, а подтемы — добавить (в том числе мы
	// сами на прошлых вопросах). Поэтому всё читаем заново перед каждым вопросом.
	q, err := c.db.getQuestion(ctx, id)
	if err != nil {
		return err
	}
	if q == nil || len(q.SubtopicIDs) > 0 || len(q.TopicIDs) == 0 {
		c.stats.changed++
		c.printf("  пропущен: вопрос изменили, пока шла разметка")
		return nil
	}
	topics, err := c.db.listTopics(ctx)
	if err != nil {
		return err
	}
	subtopics, err := c.db.listSubtopics(ctx, q.TopicIDs)
	if err != nil {
		return err
	}
	subtopics = append(subtopics, c.drafts...)

	in := buildClassifyInput(*q, topics, subtopics)
	in.Specialties = specialties
	d, err := c.ask(ctx, in)
	if err != nil {
		return err
	}

	// Ctrl+C не должен оборвать запись на полпути: решение уже есть, доводим его до базы
	ctx = context.WithoutCancel(ctx)
	entry := journalEntry{Time: time.Now(), QuestionID: q.ID, Text: q.Text, TopicIDs: q.TopicIDs, Reason: d.Reason, Subtopics: []journalSubtopic{}}
	var link []subtopicRow
	for _, s := range subtopics {
		if slices.Contains(d.ExistingIDs, s.ID) {
			link = append(link, s)
			entry.Subtopics = append(entry.Subtopics, journalSubtopic{ID: s.ID, Name: s.Name})
		}
	}
	for _, n := range d.New {
		s, created, err := c.create(ctx, n)
		if err != nil {
			return fmt.Errorf("подтема «%s» не создана: %w", n.Name, err)
		}
		link = append(link, s)
		record := journalSubtopic{ID: s.ID, Name: s.Name, IsNew: created}
		if created {
			record.Specialties = c.assignSpecialties(ctx, s, n.SpecialtyIDs, specialties)
		}
		entry.Subtopics = append(entry.Subtopics, record)
	}
	if len(link) > 0 && !c.dryRun {
		if err := c.db.linkSubtopics(ctx, q.ID, link); err != nil {
			return fmt.Errorf("подтемы не привязаны к вопросу: %w", err)
		}
	}
	c.report(topics, entry, link)
	if c.dryRun {
		return nil
	}
	if err := appendJournal(c.journal, entry); err != nil {
		return &stopError{err}
	}
	return nil
}

func (c *classifier) assignSpecialties(ctx context.Context, s subtopicRow, ids []int64, catalog []specialtyRow) []specialtyRow {
	// Обходим справочник, чтобы отбросить неизвестные и повторяющиеся id из ответа.
	var selected []specialtyRow
	for _, sp := range catalog {
		if slices.Contains(ids, sp.ID) {
			selected = append(selected, sp)
		}
	}
	if c.dryRun || len(selected) == 0 {
		return selected
	}
	if err := c.db.linkSpecialties(ctx, s.ID, selected); err != nil {
		c.printf("  предупреждение: не удалось записать специальности для «%s»: %v", s.Name, err)
		return nil
	}
	return selected
}

func (c *classifier) create(ctx context.Context, n newSubtopic) (subtopicRow, bool, error) {
	if !c.dryRun {
		s, created, err := c.db.createSubtopic(ctx, n.TopicID, n.Name, n.Description)
		if created {
			c.stats.created++
		}
		return s, created, err
	}
	c.stats.created++
	s := subtopicRow{ID: -int64(len(c.drafts) + 1), TopicID: n.TopicID, Name: n.Name, Description: &n.Description}
	c.drafts = append(c.drafts, s)
	return s, true, nil
}

func (c *classifier) report(topics []topicRow, entry journalEntry, link []subtopicRow) {
	if len(link) == 0 {
		c.stats.general++
		c.printf("  подтема не нужна")
	} else {
		c.stats.linked++
		names := map[int64]string{}
		for _, t := range topics {
			names[t.ID] = t.Name
		}
		for i, s := range link {
			what := "подтема"
			if entry.Subtopics[i].IsNew {
				what = "НОВАЯ подтема"
			}
			c.printf("  %s: %s / %s", what, names[s.TopicID], s.Name)
			for _, sp := range entry.Subtopics[i].Specialties {
				c.printf("    специальность: %s", sp.Name)
			}
		}
	}
	if entry.Reason != "" {
		c.printf("  почему: %s", entry.Reason)
	}
}

// ask спрашивает Gemini и повторяет запрос, если ошибка может пройти сама: нет связи,
// исчерпан лимит запросов, сбой на сервере, негодный ответ.
func (c *classifier) ask(ctx context.Context, in classifyInput) (classifyDecision, error) {
	for attempt := 0; ; attempt++ {
		d, err := c.ai.classify(ctx, in)
		if err == nil || ctx.Err() != nil {
			return d, err
		}
		var he *geminiHTTPError
		if errors.As(err, &he) && he.Status < 500 && he.Status != 429 && he.Status != 408 {
			return d, &stopError{err} // неверный ключ, нет такой модели и т. п.
		}
		if attempt == len(classifyRetryDelays) {
			return d, err
		}
		delay := classifyRetryDelays[attempt]
		c.printf("  не получилось: %v. Повторим через %.0f с", err, delay.Seconds())
		if err := c.sleep(ctx, delay); err != nil {
			return d, err
		}
	}
}

func buildClassifyInput(q questionRow, topics []topicRow, subtopics []subtopicRow) classifyInput {
	in := classifyInput{Question: classifyQuestion{Text: q.Text, CorrectAnswer: deref(q.CorrectAnswer), Explanation: deref(q.Explanation)}}
	if q.Answer != nil {
		in.Question.CorrectAnswer = q.Answer.String()
	}
	for _, t := range topics {
		if !slices.Contains(q.TopicIDs, t.ID) {
			continue
		}
		ct := classifyTopic{ID: t.ID, Name: t.Name, Description: deref(t.Description), Subtopics: []classifySubtopic{}}
		for _, s := range subtopics {
			if s.TopicID == t.ID {
				ct.Subtopics = append(ct.Subtopics, classifySubtopic{ID: s.ID, Name: s.Name, Description: deref(s.Description)})
			}
		}
		in.Topics = append(in.Topics, ct)
	}
	return in
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// ---------------------------------------------------------------- журнал

func (e journalEntry) matches(q questionRow) bool {
	return e.QuestionID == q.ID && e.Text == q.Text && slices.Equal(e.TopicIDs, q.TopicIDs)
}

// readJournal возвращает последнее решение по каждому вопросу. Нет файла — нет решений.
func readJournal(path string) (map[int64]journalEntry, error) {
	done := map[int64]journalEntry{}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return done, nil
	}
	if err != nil {
		return nil, fmt.Errorf("журнал: %w", err)
	}
	sc := bufio.NewScanner(bytes.NewReader(data))
	sc.Buffer(nil, len(data)+1)
	for n := 1; sc.Scan(); n++ {
		line := strings.TrimSpace(sc.Text())
		if line == "" {
			continue
		}
		var e journalEntry
		if err := json.Unmarshal([]byte(line), &e); err != nil {
			return nil, fmt.Errorf("журнал %s, строка %d: не разобрать. Исправьте или удалите эту строку", path, n)
		}
		done[e.QuestionID] = e
	}
	return done, sc.Err()
}

func appendJournal(path string, e journalEntry) error {
	line, err := json.Marshal(e)
	if err != nil {
		return err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return fmt.Errorf("журнал: %w", err)
	}
	_, err = f.Write(append(line, '\n'))
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return fmt.Errorf("журнал: %w", err)
	}
	return nil
}
