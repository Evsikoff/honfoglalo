package main

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestCloseness(t *testing.T) {
	// пример из правил: правильный ответ 1024
	cases := []struct{ answer, want float64 }{
		{1024, 100}, {1000, 97.66}, {1, 0.098}, {100000, 1.024}, {512, 50}, {2048, 50},
		{0, 0}, {-1024, 0},
	}
	sum := 0.0
	for _, c := range cases {
		got := closeness(c.answer, 1024)
		if math.Abs(got-c.want) > 0.01 {
			t.Errorf("closeness(%v, 1024) = %.3f, хотим %.3f", c.answer, got, c.want)
		}
	}
	for _, a := range []float64{1024, 1000, 1, 100000} {
		sum += closeness(a, 1024)
	}
	if s := round1(sum / 4); s != 49.7 {
		t.Errorf("S = %v, хотим 49.7", s)
	}
	if closeness(0, 0) != 100 || closeness(-5, -10) != 50 {
		t.Error("ноль и отрицательные числа считаются неверно")
	}
}

func TestSnowMassAndBase(t *testing.T) {
	for n, want := range map[int]float64{1: 1, 4: 1, 5: 1.1, 8: 1.4, 14: 2} {
		if got := snowMass(n); got != want {
			t.Errorf("snowMass(%d) = %v, хотим %v", n, got, want)
		}
	}
	want := []float64{50, 51, 52, 100, 150, 200}
	for i, w := range want {
		if got := roundBase(i+1, 50); got != w {
			t.Errorf("раунд %d: откат %v, хотим %v", i+1, got, w)
		}
	}
}

// testCatalog — две темы, у первой подтема; вопросы с уникальными вариантами.
func testCatalog(easy, hard, numbers int) *teamCatalog {
	c := &teamCatalog{Topics: []catalogTopic{
		{ID: 1, Name: "Банк", Subtopics: []catalogSubtopic{{ID: 11, Name: "Кредиты"}}},
		{ID: 2, Name: "IT", Subtopics: []catalogSubtopic{}},
	}}
	id := int64(0)
	add := func(kind string, hardQ bool, links []catalogLink) {
		id++
		q := catalogQuestion{ID: id, Kind: kind, Hard: hardQ, Text: fmt.Sprintf("Вопрос %d", id), Links: links}
		if kind == "choice" {
			q.Correct = fmt.Sprintf("верно %d", id)
			q.Wrong = []string{fmt.Sprintf("нет %d-1", id), fmt.Sprintf("нет %d-2", id), fmt.Sprintf("нет %d-3", id)}
		} else {
			q.Answer, q.AnswerText = 1024, "1024"
		}
		c.Questions = append(c.Questions, q)
	}
	for i := range easy {
		if i%2 == 0 {
			add("choice", false, []catalogLink{{Topic: 1, Subtopics: []int64{11}}})
		} else {
			add("choice", false, []catalogLink{{Topic: 2, Subtopics: []int64{}}})
		}
	}
	for range hard {
		add("choice", true, []catalogLink{{Topic: 2, Subtopics: []int64{}}})
	}
	for range numbers {
		add("number", false, []catalogLink{{Topic: 2, Subtopics: []int64{}}})
	}
	return c
}

var allTopics = teamSelection{TopicIDs: []int64{1, 2}, SubtopicIDs: []int64{11}}

func newTestGame(t *testing.T, size int) (*teamGame, *rand.Rand, time.Time) {
	t.Helper()
	rng := rand.New(rand.NewPCG(1, 2))
	rounds, pool, err := drawDeck(testCatalog(20, 5, 8), allTopics, nil, rng)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	g := newTeamGame("g1", "Команда", size, teamUser{ID: "u1", CanPlay: true}, "Капитан", allTopics, rounds, pool, 33, now, rng)
	return g, rng, now
}

func mustAct(t *testing.T, g *teamGame, m *teamMember, a teamAction, now time.Time, rng *rand.Rand) {
	t.Helper()
	if err := g.act(m, a, now, rng); err != nil {
		t.Fatalf("%s (%+v): %v", m.Name, a, err)
	}
}

func value(v float64) *float64 { return &v }

// calibrate: все отвечают правильно (100 баллов), значит S = 100.
func calibrate(t *testing.T, g *teamGame, now time.Time, rng *rand.Rand) {
	t.Helper()
	if g.Phase != phaseCalibration {
		t.Fatalf("раунд %d: фаза %s, ждём пристрелку", g.Round, g.Phase)
	}
	for _, m := range g.active() {
		mustAct(t, g, m, teamAction{Type: "estimate", Value: value(g.round().Calibration.Answer)}, now, rng)
	}
	if g.Phase != phaseResult {
		t.Fatalf("после пристрелки фаза %s", g.Phase)
	}
}

func TestTeamGameFullRun(t *testing.T) {
	g, rng, now := newTestGame(t, 4)
	capt := g.Members[0]

	// раунд 1: отвечает один — капитан, и правильно
	q := g.round().Questions[0]
	mustAct(t, g, capt, teamAction{Type: "answer", Option: q.Correct}, now, rng)
	if g.Phase != phaseCalibration {
		t.Fatalf("раунд 1 не пройден: %s", g.Phase)
	}
	// пристрелка: 1000 при верном 1024 → 97.7 м
	mustAct(t, g, capt, teamAction{Type: "estimate", Value: value(1000)}, now, rng)
	if o := g.round().Outcome; g.Phase != phaseResult || o.S != 97.7 || o.Gained != 97.7 || g.Distance != 97.7 {
		t.Fatalf("итог раунда 1: фаза %s, %+v, ком %v", g.Phase, o, g.Distance)
	}
	// дальше без команды не пускают
	if err := g.act(capt, teamAction{Type: "next"}, now, rng); err == nil || !strings.Contains(err.Error(), "Ждём команду") {
		t.Fatalf("раунд 2 начался без команды: %v", err)
	}
	var team []*teamMember
	team = append(team, capt)
	for i := 2; i <= 5; i++ { // пятеро при заявленных четырёх: снежная масса ×1,1
		m, err := g.join(teamUser{ID: fmt.Sprintf("u%d", i)}, fmt.Sprintf("Игрок %d", i), now)
		if err != nil {
			t.Fatal(err)
		}
		team = append(team, m)
	}
	mustAct(t, g, team[1], teamAction{Type: "next"}, now, rng)

	// раунд 2: все отвечают правильно; пока ответили не все, раунд идёт
	q = g.round().Questions[0]
	for i, m := range team {
		mustAct(t, g, m, teamAction{Type: "answer", Option: q.Correct}, now, rng)
		if i < len(team)-1 && g.Phase != phaseTask {
			t.Fatalf("раунд 2 закончился, когда ответили %d из %d", i+1, len(team))
		}
	}
	calibrate(t, g, now, rng)
	if o := g.round().Outcome; o.Gained != round1(101*1.1) || o.Multiplier != 1.1 {
		t.Fatalf("раунд 2: %+v", o)
	}
	mustAct(t, g, capt, teamAction{Type: "next"}, now, rng)

	// раунд 3: у пятерых — текст вопроса и все четыре варианта, правильный показан
	r := g.round()
	if !g.correctShown() || len(r.PartOf) != 5 {
		t.Fatalf("раунд 3: части %v", r.PartOf)
	}
	var holder, wrong *teamMember
	for _, m := range team {
		switch p := r.PartOf[m.ID]; {
		case p == r.Questions[0].Correct+1:
			holder = m
		case p > 0:
			wrong = m
		}
	}
	v := g.view(wrong, now)
	if v.Task.PartKind != "option" || v.Task.PartText == r.Questions[0].Options[r.Questions[0].Correct] {
		t.Fatalf("раунд 3: игрок с неверным вариантом видит %+v", v.Task)
	}
	mustAct(t, g, holder, teamAction{Type: "claim"}, now, rng)
	calibrate(t, g, now, rng)
	mustAct(t, g, capt, teamAction{Type: "next"}, now, rng)

	// раунд 4: четыре вопроса, один сложный
	r = g.round()
	hard := 0
	for _, q := range r.Questions {
		if q.Hard {
			hard++
		}
	}
	if len(r.Questions) != 4 || hard != 1 {
		t.Fatalf("раунд 4: %d вопросов, сложных %d", len(r.Questions), hard)
	}
	for _, m := range team {
		for i, q := range r.Questions {
			mustAct(t, g, m, teamAction{Type: "answer", Question: i, Option: q.Correct}, now, rng)
		}
	}
	calibrate(t, g, now, rng)
	mustAct(t, g, capt, teamAction{Type: "next"}, now, rng)

	// раунд 5: хранители выбирают в своих наборах; зрители видят вопросы, но не варианты
	r = g.round()
	for _, m := range team {
		v := g.view(m, now)
		holds := slices.Contains(r.SetOwner, m.ID)
		if holds != (v.Task.Role == "holder") || (!holds && (len(v.Task.Questions) != 4 || v.Task.Questions[0].Options != nil)) {
			t.Fatalf("раунд 5: %s видит %+v", m.Name, v.Task)
		}
		for _, s := range v.Task.Sets {
			if (s.Options != nil) != (s.Owner == m.ID) {
				t.Fatalf("раунд 5: %s видит чужой набор", m.Name)
			}
		}
	}
	for s, owner := range r.SetOwner {
		mustAct(t, g, g.member(owner), teamAction{Type: "pick", Set: s, Option: r.Questions[r.SetQuestion[s]].Correct}, now, rng)
	}
	calibrate(t, g, now, rng)
	mustAct(t, g, capt, teamAction{Type: "next"}, now, rng)

	// раунд 6: 16 вариантов вперемешку у хранителей, нужно выбрать четыре верных
	r = g.round()
	h := g.member(r.Holders[0])
	if v := g.view(h, now); len(v.Task.Pool) != 16 {
		t.Fatalf("раунд 6: у хранителя %d вариантов", len(v.Task.Pool))
	}
	for i, po := range r.Pool {
		if r.Questions[po.Q].Correct == po.O {
			mustAct(t, g, h, teamAction{Type: "toggle", Option: i}, now, rng)
		}
	}
	mustAct(t, g, h, teamAction{Type: "submit"}, now, rng)
	calibrate(t, g, now, rng)
	mustAct(t, g, capt, teamAction{Type: "next"}, now, rng)
	if g.Phase != phaseFinished || g.roundsWon() != 6 {
		t.Fatalf("игра не закончилась: %s, пройдено %d", g.Phase, g.roundsWon())
	}
	// 97.7 + 101×1.1 + 102 + 200×1.1 + 300×1.1 + 400×1.1
	if want := round1(97.7 + 111.1 + 102 + 220 + 330 + 440); g.Distance != want {
		t.Fatalf("ком прокатился на %v м, хотим %v", g.Distance, want)
	}
}

func TestTeamRoundFailuresAndRoles(t *testing.T) {
	g, rng, now := newTestGame(t, 4)
	capt := g.Members[0]
	q := g.round().Questions[0]
	mustAct(t, g, capt, teamAction{Type: "answer", Option: (q.Correct + 1) % 4}, now, rng)
	if g.Phase != phaseResult || g.round().Outcome.Success || g.Distance != 0 {
		t.Fatalf("неверный ответ в раунде 1: фаза %s, ком %v", g.Phase, g.Distance)
	}
	// раунд 3 при четверых: частей пять, одна не роздана
	var team = []*teamMember{capt}
	for i := 2; i <= 4; i++ {
		m, _ := g.join(teamUser{ID: fmt.Sprintf("u%d", i)}, fmt.Sprintf("Игрок %d", i), now)
		team = append(team, m)
	}
	mustAct(t, g, capt, teamAction{Type: "next"}, now, rng)
	q = g.round().Questions[0]
	for _, m := range team[:3] {
		mustAct(t, g, m, teamAction{Type: "answer", Option: q.Correct}, now, rng)
	}
	mustAct(t, g, team[3], teamAction{Type: "answer", Option: (q.Correct + 1) % 4}, now, rng)
	if o := g.round().Outcome; g.Phase != phaseResult || o.Success || !strings.Contains(o.Reason, "Игрок 4") {
		t.Fatalf("раунд 2 с ошибкой: %s %+v", g.Phase, o)
	}
	mustAct(t, g, capt, teamAction{Type: "next"}, now, rng)
	r := g.round()
	parts := map[int]bool{}
	for _, p := range r.PartOf {
		parts[p] = true
	}
	if len(r.PartOf) != 4 || len(parts) != 4 || !parts[0] {
		t.Fatalf("раунд 3: части %v", r.PartOf)
	}
	missing := r.PartOrder[4]
	if g.correctShown() != (missing != r.Questions[0].Correct+1) {
		t.Fatal("correctShown врёт")
	}
	// пятый получает недостающую часть
	fifth, _ := g.join(teamUser{ID: "u5"}, "Пятый", now)
	if r.PartOf[fifth.ID] != missing || !g.correctShown() {
		t.Fatalf("пятому досталась часть %d, ждали %d", r.PartOf[fifth.ID], missing)
	}
	// вышедшего можно убрать, его часть переходит к следующему пришедшему
	later := now.Add(time.Minute)
	for _, m := range g.active() {
		if m != fifth {
			m.lastSeen = later
		}
	}
	if err := g.act(capt, teamAction{Type: "remove", Member: capt.ID}, later, rng); err == nil {
		t.Fatal("себя убрать удалось")
	}
	if err := g.act(team[1], teamAction{Type: "remove", Member: team[2].ID}, later, rng); err == nil {
		t.Fatal("убрали того, кто в игре")
	}
	mustAct(t, g, capt, teamAction{Type: "remove", Member: fifth.ID}, later, rng)
	if g.isActive(fifth.ID) || g.view(capt, later).Multiplier != 1 {
		t.Fatal("ушедший всё ещё в команде")
	}
	sixth, _ := g.join(teamUser{ID: "u6"}, "Шестой", later)
	if r.PartOf[sixth.ID] != missing {
		t.Fatalf("часть ушедшего не перешла новому: %d", r.PartOf[sixth.ID])
	}
}

// Пристрелка ждёт всех; если ждали только ушедшего, его удаление завершает её.
func TestRemoveFinishesCalibration(t *testing.T) {
	g, rng, now := newTestGame(t, 4)
	capt := g.Members[0]
	gone, _ := g.join(teamUser{ID: "u2"}, "Ушедший", now)
	mustAct(t, g, capt, teamAction{Type: "answer", Option: g.round().Questions[0].Correct}, now, rng)
	mustAct(t, g, capt, teamAction{Type: "estimate", Value: value(512)}, now, rng)
	if g.Phase != phaseCalibration {
		t.Fatal("пристрелка закончилась без второго игрока")
	}
	later := now.Add(time.Minute)
	capt.lastSeen = later
	mustAct(t, g, capt, teamAction{Type: "remove", Member: gone.ID}, later, rng)
	if g.Phase != phaseResult || g.Distance != 50 {
		t.Fatalf("после удаления: фаза %s, ком %v", g.Phase, g.Distance)
	}
}

func TestDrawDeck(t *testing.T) {
	rng := rand.New(rand.NewPCG(3, 4))
	if _, _, err := drawDeck(testCatalog(10, 4, 6), allTopics, nil, rng); err == nil {
		t.Fatal("14 вопросов с вариантами хватило на партию")
	}
	// выбрана только подтема: в выборке лишь половина лёгких вопросов, а пристрелочные — из других тем
	sub, pool, err := drawDeck(testCatalog(40, 5, 6), teamSelection{SubtopicIDs: []int64{11}}, nil, rng)
	if err != nil || pool != 20 || sub[5].Calibration.ID == 0 || sub[3].Questions[0].Hard != false {
		// сложных в подтеме нет: их места занимают лёгкие, а пристрелочные берутся из всех тем
		t.Fatalf("подтема: в выборке %d, ошибка %v", pool, err)
	}
	c := testCatalog(30, 5, 8)
	rounds, _, err := drawDeck(c, teamSelection{TopicIDs: []int64{2}, SubtopicIDs: []int64{11}}, nil, rng)
	if err != nil {
		t.Fatal(err)
	}
	seen := map[int64]bool{}
	for _, r := range rounds {
		for _, q := range append(slices.Clone(r.Questions), r.Calibration) {
			if seen[q.ID] {
				t.Fatalf("вопрос %d в партии дважды", q.ID)
			}
			seen[q.ID] = true
		}
		if r.Calibration.Options != nil {
			t.Fatal("пристрелочный вопрос — с вариантами")
		}
		for _, q := range r.Questions {
			if q.Options[q.Correct] != fmt.Sprintf("верно %d", q.ID) {
				t.Fatalf("вопрос %d: правильный вариант потерялся при перемешивании", q.ID)
			}
		}
	}
	// заданные команде раньше вопросы берутся, только если новых не хватает
	asked := map[int64]bool{}
	for id := range seen {
		asked[id] = true
	}
	rounds, _, _ = drawDeck(c, allTopics, asked, rng)
	repeats := 0
	for _, r := range rounds {
		for _, q := range r.Questions {
			if asked[q.ID] {
				repeats++
			}
		}
	}
	if repeats != 0 { // 30 лёгких + 5 сложных, задано 15: свежих хватает (12 лёгких из 18, сложных 2 — добор лёгкими)
		t.Fatalf("повторов %d при достатке новых вопросов", repeats)
	}
}

func TestDrawDeckAvoidsClashesInRound6(t *testing.T) {
	c := testCatalog(30, 6, 6)
	for i := range c.Questions { // у всех вопросов общий неверный вариант «Не знаю»
		if c.Questions[i].Kind == "choice" && i%3 != 0 {
			c.Questions[i].Wrong[2] = "Не знаю"
		}
	}
	rounds, _, err := drawDeck(c, allTopics, nil, rand.New(rand.NewPCG(5, 6)))
	if err != nil {
		t.Fatal(err)
	}
	texts := map[string]bool{}
	for _, q := range rounds[5].Questions {
		for _, o := range q.Options {
			if texts[teamKey(o)] {
				t.Fatalf("в раунде 6 повторяется вариант %q", o)
			}
			texts[teamKey(o)] = true
		}
	}
}

func TestTeamGameSnapshotRoundTrip(t *testing.T) {
	g, rng, now := newTestGame(t, 4)
	rec, err := g.record()
	if err != nil {
		t.Fatal(err)
	}
	var back teamGame
	if err := json.Unmarshal(rec.State, &back); err != nil {
		t.Fatal(err)
	}
	if err := back.restore(now); err != nil {
		t.Fatal(err)
	}
	q := back.round().Questions[0]
	mustAct(t, &back, back.Members[0], teamAction{Type: "answer", Option: q.Correct}, now, rng)
	mustAct(t, &back, back.Members[0], teamAction{Type: "estimate", Value: value(1024)}, now, rng)
	if back.Distance != 100 {
		t.Fatalf("после восстановления ком прокатился на %v", back.Distance)
	}
}

// ---------------------------------------------------------------- запросы

type fakeTeamBackend struct {
	mu    sync.Mutex
	cat   *teamCatalog
	saved map[string]teamRecord
	noTbl bool
}

func (f *fakeTeamBackend) teamLogin(_ context.Context, device string) (teamUser, error) {
	return teamUser{ID: "user-" + device, CanPlay: !strings.HasPrefix(device, "noplay")}, nil
}
func (f *fakeTeamBackend) teamCatalog(context.Context) (*teamCatalog, error) { return f.cat, nil }
func (f *fakeTeamBackend) teamAsked(context.Context, string) ([]int64, error) {
	if f.noTbl {
		return nil, errTeamStoreMissing
	}
	return nil, nil
}
func (f *fakeTeamBackend) teamSave(_ context.Context, rec teamRecord) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.noTbl {
		return errTeamStoreMissing
	}
	f.saved[rec.ID] = rec
	return nil
}
func (f *fakeTeamBackend) teamLoad(_ context.Context, id string) (json.RawMessage, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if rec, ok := f.saved[id]; ok {
		return rec.State, nil
	}
	return nil, nil
}
func (f *fakeTeamBackend) teamBoard(context.Context) ([]teamBoardRow, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	var rows []teamBoardRow
	for _, r := range f.saved {
		rows = append(rows, teamBoardRow{ID: r.ID, TeamName: r.TeamName, Distance: r.Distance, Status: r.Status, UpdatedAt: r.UpdatedAt})
	}
	return rows, nil
}

func newTeamTestApp() (*app, *fakeTeamBackend) {
	be := &fakeTeamBackend{cat: testCatalog(20, 5, 8), saved: map[string]teamRecord{}}
	a, _ := newTestApp(func(string, map[string]any) (json.RawMessage, error) { return nil, nil })
	a.team = newTeamHub(be)
	return a, be
}

func TestTeamAPI(t *testing.T) {
	a, be := newTeamTestApp()
	h := a.routes()

	if code, _ := do(t, h, "GET", "/api/team/catalog", "noplay-device-1", ""); code != http.StatusForbidden {
		t.Fatalf("без права «Играть»: %d", code)
	}
	code, cat := do(t, h, "GET", "/api/team/catalog", "device-captain", "")
	if code != 200 || len(cat["questions"].([]any)) != 33 || len(cat["topics"].([]any)) != 2 {
		t.Fatalf("каталог: %d %v", code, cat)
	}
	if strings.Contains(fmt.Sprint(cat), "верно") {
		t.Fatal("в каталоге для лобби видны ответы")
	}
	if code, out := do(t, h, "POST", "/api/team/games", "device-captain", `{"team_name":"Альфа","team_size":3,"player_name":"Петя","topic_ids":[1,2],"subtopic_ids":[11]}`); code != 400 {
		t.Fatalf("команда из троих: %d %v", code, out)
	}
	code, out := do(t, h, "POST", "/api/team/games", "device-captain", `{"team_name":"  Альфа  ","team_size":4,"player_name":"Петя","topic_ids":[1,2],"subtopic_ids":[11]}`)
	id, _ := out["id"].(string)
	if code != 200 || !gameIDRe.MatchString(id) {
		t.Fatalf("создание: %d %v", code, out)
	}
	if code, _ := do(t, h, "GET", "/api/team/games/00000000-0000-4000-8000-000000000000", "device-captain", ""); code != 404 {
		t.Fatalf("чужая ссылка: %d", code)
	}

	// по ссылке приходит новенький: видит команду, но не вопрос, пока не присоединится
	code, st := do(t, h, "GET", "/api/team/games/"+id, "device-guest", "")
	if code != 200 || st["me"] != nil || st["task"] != nil || st["team_name"] != "Альфа" {
		t.Fatalf("гость: %d %v", code, st)
	}
	code, st = do(t, h, "POST", "/api/team/games/"+id+"/join", "device-guest", `{"name":"Лиза"}`)
	if code != 200 || st["me"] == nil || len(st["members"].([]any)) != 2 || st["task"] == nil {
		t.Fatalf("присоединение: %d %v", code, st)
	}
	if strings.Contains(fmt.Sprint(st), "correct") {
		t.Fatal("во время раунда виден правильный ответ")
	}

	// длинный опрос: запрос с текущей версией ждёт, пока кто-то не ответит
	version := int64(st["version"].(float64))
	done := make(chan map[string]any)
	go func() {
		_, out := do(t, h, "GET", fmt.Sprintf("/api/team/games/%s?v=%d", id, version), "device-captain", "")
		done <- out
	}()
	select {
	case <-done:
		t.Fatal("опрос вернулся без перемен")
	case <-time.After(100 * time.Millisecond):
	}
	g, _ := a.team.game(context.Background(), id)
	correct := g.round().Questions[0].Correct
	code, st = do(t, h, "POST", "/api/team/games/"+id+"/act", "device-guest", fmt.Sprintf(`{"type":"answer","option":%d}`, correct))
	if code != 200 || st["phase"] != phaseCalibration {
		t.Fatalf("ответ: %d %v", code, st)
	}
	select {
	case out := <-done:
		if out["phase"] != phaseCalibration {
			t.Fatalf("опрос вернул %v", out["phase"])
		}
	case <-time.After(2 * time.Second):
		t.Fatal("опрос не проснулся")
	}
	if code, out := do(t, h, "POST", "/api/team/games/"+id+"/act", "device-guest", `{"type":"answer","option":0}`); code != 409 {
		t.Fatalf("ответ после конца раунда: %d %v", code, out)
	}

	// сохранение и подъём из базы после перезапуска
	a.team.flush(context.Background())
	if rec, ok := be.saved[id]; !ok || rec.TeamKey != "альфа" || len(rec.QuestionIDs) != 21 {
		t.Fatalf("сохранено: %+v", be.saved[id])
	}
	a.team = newTeamHub(be)
	h = a.routes()
	code, st = do(t, h, "GET", "/api/team/games/"+id, "device-guest", "")
	if code != 200 || st["phase"] != phaseCalibration || st["me"] == nil {
		t.Fatalf("после перезапуска: %d %v", code, st)
	}
	code, out = do(t, h, "GET", "/api/team/leaderboard?game="+id, "device-guest", "")
	teams, _ := out["teams"].([]any)
	if code != 200 || len(teams) != 1 || teams[0].(map[string]any)["current"] != true || strings.Contains(fmt.Sprint(out), id) {
		t.Fatalf("рекорды: %d %v", code, out)
	}
}

func TestTeamWithoutStoreTable(t *testing.T) {
	a, be := newTeamTestApp()
	be.noTbl = true
	h := a.routes()
	code, out := do(t, h, "POST", "/api/team/games", "device-1", `{"team_name":"Бета","team_size":4,"player_name":"Ваня","topic_ids":[1,2],"subtopic_ids":[11]}`)
	if code != 200 {
		t.Fatalf("без таблицы игра не создаётся: %d %v", code, out)
	}
	a.team.flush(context.Background())
	if !a.team.storeOff.Load() {
		t.Fatal("сервер не заметил, что таблицы нет")
	}
	if code, _ := do(t, h, "GET", "/api/team/games/"+out["id"].(string), "device-1", ""); code != 200 {
		t.Fatalf("партия из памяти: %d", code)
	}
}

var _ = httptest.NewRecorder
