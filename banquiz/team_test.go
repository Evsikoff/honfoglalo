package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"reflect"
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
	if o := g.round().Outcome; g.Phase == phaseResult && o != nil && o.Success && !o.Calibrated {
		mustAct(t, g, g.Members[0], teamAction{Type: "next"}, now, rng)
	}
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

func pickCorrect6(t *testing.T, g *teamGame, now time.Time, rng *rand.Rand) {
	t.Helper()
	r := g.round()
	var correct []int
	for i, po := range r.Pool {
		if r.Questions[po.Q].Correct == po.O {
			correct = append(correct, i)
		}
	}
	holders := g.holders6()
	for i, h := range holders {
		for _, option := range correct {
			mustAct(t, g, h, teamAction{Type: "toggle", Option: option}, now, rng)
		}
		mustAct(t, g, h, teamAction{Type: "submit", Confirm: i == len(holders)-1}, now, rng)
		if i < len(holders)-1 && g.Phase != phaseTask {
			t.Fatalf("раунд 6 закончился после ответа %s", h.Name)
		}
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

	// раунд 2: все отвечают правильно; пока ответили не все, раунд идёт.
	// Последний ответ закрывает раунд, поэтому идёт с подтверждением
	q = g.round().Questions[0]
	for i, m := range team {
		mustAct(t, g, m, teamAction{Type: "answer", Option: q.Correct, Confirm: i == len(team)-1}, now, rng)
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
		for _, p := range r.PartOf[m.ID] {
			switch {
			case p == r.Questions[0].Correct+1:
				holder = m
			case p > 0:
				wrong = m
			}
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

	// раунд 6: 16 вариантов вперемешку у хранителей, каждый выбирает сам
	r = g.round()
	if v := g.view(g.member(r.Holders[0]), now); len(v.Task.Pool) != 16 {
		t.Fatalf("раунд 6: у хранителя %d вариантов", len(v.Task.Pool))
	}
	pickCorrect6(t, g, now, rng)
	if g.Phase != phaseResult || !g.round().Outcome.Success {
		t.Fatalf("раунд 6 после одинаковых верных выборов: фаза %s %+v", g.Phase, g.round().Outcome)
	}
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
	// раунд 3 при четверых: все пять частей розданы, одному достаются два варианта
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
	mustAct(t, g, team[3], teamAction{Type: "answer", Option: (q.Correct + 1) % 4, Confirm: true}, now, rng)
	if o := g.round().Outcome; g.Phase != phaseResult || o.Success || !strings.Contains(o.Reason, "Игрок 4") {
		t.Fatalf("раунд 2 с ошибкой: %s %+v", g.Phase, o)
	}
	mustAct(t, g, capt, teamAction{Type: "next"}, now, rng)
	r := g.round()
	held := map[int]int{}
	var dual, reader *teamMember
	for _, m := range team {
		parts := r.PartOf[m.ID]
		if slices.Contains(parts, 0) {
			reader = m
			if len(parts) != 1 {
				t.Fatalf("текст вопроса смешан с вариантом: %v", parts)
			}
		} else if len(parts) == 2 {
			dual = m
		} else if len(parts) != 1 {
			t.Fatalf("раунд 3: у %s части %v", m.Name, parts)
		}
		for _, p := range parts {
			held[p]++
		}
	}
	if reader == nil || dual == nil || len(held) != 5 || !g.correctShown() {
		t.Fatalf("раунд 3 при четверых: части %v", r.PartOf)
	}
	if v := g.view(dual, now).Task; len(v.PartOptions) != 2 || v.PartKind != "option" {
		t.Fatalf("два варианта не показаны: %+v", v)
	}
	for p, n := range held {
		if n != 1 {
			t.Fatalf("часть %d роздана %d раз", p, n)
		}
	}
	shared := slices.Clone(r.PartOf[dual.ID])
	// пятый забирает один из двух вариантов
	fifth, _ := g.join(teamUser{ID: "u5"}, "Пятый", now)
	if len(r.PartOf[fifth.ID]) != 1 || !slices.Contains(shared, r.PartOf[fifth.ID][0]) || len(r.PartOf[dual.ID]) != 1 || !g.correctShown() {
		t.Fatalf("пятому досталось %v, у двоих вариантов осталось %v", r.PartOf[fifth.ID], r.PartOf[dual.ID])
	}
	missing := r.PartOf[fifth.ID][0]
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
	if len(r.PartOf[sixth.ID]) != 1 || r.PartOf[sixth.ID][0] != missing {
		t.Fatalf("часть ушедшего не перешла новому: %v", r.PartOf[sixth.ID])
	}
}

func TestPartOfLoadsOldAndNew(t *testing.T) {
	var old teamRound
	if err := json.Unmarshal([]byte(`{"part_of":{"1":0,"2":3}}`), &old); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(old.PartOf[1], partSet{0}) || !slices.Equal(old.PartOf[2], partSet{3}) {
		t.Fatalf("старые части: %v", old.PartOf)
	}
	raw, err := json.Marshal(teamRound{PartOf: map[int]partSet{1: {0}, 2: {3, 4}}})
	if err != nil {
		t.Fatal(err)
	}
	var next teamRound
	if err := json.Unmarshal(raw, &next); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(next.PartOf[1], partSet{0}) || !slices.Equal(next.PartOf[2], partSet{3, 4}) {
		t.Fatalf("новые части: %s → %v", raw, next.PartOf)
	}
}

// Пристрелка ждёт всех; если ждали только ушедшего, его удаление завершает её.
// У вопросов партии есть темы с подтемами: в задании, в пристрелке и в разборе после раунда.
func TestQuestionTopics(t *testing.T) {
	c := testCatalog(0, 0, 0)
	q := catalogQuestion{Links: []catalogLink{{Topic: 2, Subtopics: []int64{}}, {Topic: 1, Subtopics: []int64{11}}}}
	got := c.topicTags(&q)
	want := []topicTag{{Name: "Банк", Subtopics: []string{"Кредиты"}}, {Name: "IT"}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("темы вопроса: %+v, ждали %+v", got, want)
	}

	g, rng, now := newTestGame(t, 4)
	for _, r := range g.Rounds {
		for _, rq := range append(slices.Clone(r.Questions), r.Calibration) {
			if len(rq.Topics) == 0 {
				t.Fatalf("раунд %d: у вопроса %d нет тем", r.No, rq.ID)
			}
		}
	}
	capt := g.Members[0]
	r := g.round()
	if v := g.view(capt, now); !reflect.DeepEqual(v.Task.Questions[0].Topics, r.Questions[0].Topics) {
		t.Fatalf("темы в задании: %+v", v.Task.Questions[0].Topics)
	}
	mustAct(t, g, capt, teamAction{Type: "answer", Option: r.Questions[0].Correct}, now, rng)
	if v := g.view(capt, now); !reflect.DeepEqual(v.Calibration.Topics, r.Calibration.Topics) {
		t.Fatalf("темы в пристрелке: %+v", v.Calibration.Topics)
	}
	calibrate(t, g, now, rng)
	v := g.view(capt, now)
	if !reflect.DeepEqual(v.Result.Questions[0].Topics, r.Questions[0].Topics) || !reflect.DeepEqual(v.Result.Number.Topics, r.Calibration.Topics) {
		t.Fatalf("темы в разборе: %+v / %+v", v.Result.Questions[0].Topics, v.Result.Number.Topics)
	}

	// раунд 3: темы видит тот, кому достался текст вопроса, а не те, у кого варианты
	team := []*teamMember{capt}
	for i := 2; i <= 4; i++ {
		m, _ := g.join(teamUser{ID: fmt.Sprintf("u%d", i)}, fmt.Sprintf("Игрок %d", i), now)
		team = append(team, m)
	}
	mustAct(t, g, capt, teamAction{Type: "next"}, now, rng)
	for i, m := range team {
		mustAct(t, g, m, teamAction{Type: "answer", Option: g.round().Questions[0].Correct, Confirm: i == len(team)-1}, now, rng)
	}
	calibrate(t, g, now, rng)
	mustAct(t, g, capt, teamAction{Type: "next"}, now, rng)
	r = g.round()
	for _, m := range team {
		tv := g.view(m, now).Task
		if tv.PartKind == "question" && !reflect.DeepEqual(tv.PartTopics, r.Questions[0].Topics) || tv.PartKind == "option" && tv.PartTopics != nil {
			t.Fatalf("раунд 3, %s (%s): темы %+v", m.Name, tv.PartKind, tv.PartTopics)
		}
	}
}

// В раунде 2 все видят, кто как ответил, но не правильный вариант; последний ответ сервер
// принимает только с подтверждением, а последнему отвечающему об этом сообщает.
func TestRound2VotesAndLastAnswer(t *testing.T) {
	g, rng, now := newTestGame(t, 4)
	capt := g.Members[0]
	capt.Avatar = 37
	mustAct(t, g, capt, teamAction{Type: "answer", Option: g.round().Questions[0].Correct}, now, rng)
	calibrate(t, g, now, rng)
	team := []*teamMember{capt}
	for i := 2; i <= 4; i++ {
		m, err := g.join(teamUser{ID: fmt.Sprintf("u%d", i)}, fmt.Sprintf("Игрок %d", i), now)
		if err != nil {
			t.Fatal(err)
		}
		team = append(team, m)
	}
	mustAct(t, g, capt, teamAction{Type: "next"}, now, rng)
	roster := g.view(team[1], now).Members
	if roster[0].ID != capt.ID || !roster[0].Captain || roster[0].Avatar != capt.Avatar {
		t.Fatal("во втором раунде участник должен видеть тимлида с его аватаром")
	}
	q := g.round().Questions[0]
	wrong := (q.Correct + 1) % 4

	task := func(m *teamMember) *taskView {
		t.Helper()
		v := g.view(m, now)
		if v.Task == nil || len(v.Task.Questions) != 1 {
			t.Fatalf("%s: нет задания раунда 2: %+v", m.Name, v.Task)
		}
		return v.Task
	}

	// капитан ответил неверно — остальные видят его выбор
	mustAct(t, g, capt, teamAction{Type: "answer", Option: wrong}, now, rng)
	tv := task(team[1])
	votes := tv.Questions[0].Votes
	if len(votes) != 4 || !slices.Equal(votes[wrong], []int{capt.ID}) || tv.Questions[0].My != nil || tv.Final {
		t.Fatalf("голоса после ответа капитана: %+v", tv)
	}
	data, _ := json.Marshal(g.view(team[1], now))
	if strings.Contains(string(data), "correct") {
		t.Fatalf("в задании раунда 2 виден правильный ответ: %s", data)
	}

	// двое отвечают — четвёртый последний: ему сообщают, остальным — нет
	mustAct(t, g, team[1], teamAction{Type: "answer", Option: q.Correct}, now, rng)
	mustAct(t, g, team[2], teamAction{Type: "answer", Option: q.Correct}, now, rng)
	if !task(team[3]).Final || task(capt).Final || task(team[1]).Final {
		t.Fatal("последним отвечающим должен быть только четвёртый")
	}
	// без подтверждения его ответ не принимается
	err := g.act(team[3], teamAction{Type: "answer", Option: q.Correct}, now, rng)
	var te *teamError
	if !errors.As(err, &te) || te.status != http.StatusConflict || !strings.Contains(te.msg, "последним") {
		t.Fatalf("последний ответ без подтверждения: %v", err)
	}
	if g.Phase != phaseTask || g.round().answeredAll(team[3].ID) {
		t.Fatalf("ответ без подтверждения записан: фаза %s", g.Phase)
	}
	// уже ответившие меняют ответ без подтверждения: раунд от этого не закрывается
	mustAct(t, g, capt, teamAction{Type: "answer", Option: q.Correct}, now, rng)
	if g.Phase != phaseTask || !slices.Equal(task(team[3]).Questions[0].Votes[q.Correct], []int{capt.ID, team[1].ID, team[2].ID}) {
		t.Fatalf("смена ответа капитана: фаза %s", g.Phase)
	}
	// пришёл пятый — четвёртый больше не последний и отвечает без подтверждения
	fifth, err := g.join(teamUser{ID: "u5"}, "Игрок 5", now)
	if err != nil {
		t.Fatal(err)
	}
	if task(team[3]).Final || task(fifth).Final {
		t.Fatal("при двух неответивших последнего нет")
	}
	mustAct(t, g, team[3], teamAction{Type: "answer", Option: q.Correct}, now, rng)
	if !task(fifth).Final {
		t.Fatal("пятый теперь последний")
	}
	mustAct(t, g, fifth, teamAction{Type: "answer", Option: q.Correct, Confirm: true}, now, rng)
	if g.Phase != phaseResult || !g.round().Outcome.Success || g.round().Outcome.Calibrated {
		t.Fatalf("раунд 2 после подтверждённого последнего ответа: фаза %s", g.Phase)
	}
	if view := g.view(fifth, now).Result; view == nil || view.Questions[0].Correct == "" {
		t.Fatalf("после успеха раунда 2 нет разбора: %+v", view)
	}
	mustAct(t, g, fifth, teamAction{Type: "next"}, now, rng)
	if g.Phase != phaseCalibration {
		t.Fatalf("после разбора раунда 2 фаза %s", g.Phase)
	}
	view := g.view(fifth, now).Calibration
	if view == nil || view.DurationMS != 10000 || view.RemainingMS != 10000 {
		t.Fatalf("пристрелка раунда 2 без общего таймера: %+v", view)
	}
	mustAct(t, g, fifth, teamAction{Type: "estimate", Value: value(1024)}, now, rng)
	if err := g.act(fifth, teamAction{Type: "estimate", Value: value(1)}, now, rng); err == nil {
		t.Fatal("повторный ответ на пристрелке принят")
	}
}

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
	numberSeconds int64
	mu            sync.Mutex
	cat           *teamCatalog
	saved         map[string]teamRecord
	noTbl         bool
}

func (f *fakeTeamBackend) teamLogin(_ context.Context, device string) (teamUser, error) {
	return teamUser{ID: "user-" + device, CanPlay: !strings.HasPrefix(device, "noplay")}, nil
}
func (f *fakeTeamBackend) teamCatalog(context.Context) (*teamCatalog, error) { return f.cat, nil }
func (f *fakeTeamBackend) miniGameBoard(context.Context, string) ([]miniGameScore, error) {
	return []miniGameScore{}, nil
}
func (f *fakeTeamBackend) teamNumberSeconds(context.Context) (int64, error) {
	if f.numberSeconds == 0 {
		return defaultNumberSeconds, nil
	}
	return f.numberSeconds, nil
}
func (f *fakeTeamBackend) teamHistory(_ context.Context, userID string) ([]teamHistoryRow, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.noTbl {
		return nil, errTeamStoreMissing
	}
	var rows []teamHistoryRow
	for _, r := range f.saved {
		var g teamGame
		if err := json.Unmarshal(r.State, &g); err != nil {
			return nil, err
		}
		if row, ok := g.historyRow(userID); ok {
			rows = append(rows, row)
		}
	}
	return rows, nil
}
func (f *fakeTeamBackend) teamAsked(_ context.Context, userID string) (map[int64]bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.noTbl {
		return nil, errTeamStoreMissing
	}
	asked := make(map[int64]bool)
	for _, row := range f.saved {
		var g teamGame
		if err := json.Unmarshal(row.State, &g); err != nil {
			return nil, err
		}
		if g.memberByUser(userID) != nil {
			g.markAsked(asked)
		}
	}
	return asked, nil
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
func (f *fakeTeamBackend) teamBoard(context.Context, bool) ([]teamBoardRow, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	var rows []teamBoardRow
	for _, r := range f.saved {
		rows = append(rows, teamBoardRow{
			ID: r.ID, TeamName: r.TeamName, CreatedBy: r.CreatedBy, Distance: r.Distance,
			MembersCount: r.MembersCount, RoundsWon: r.RoundsWon, Round: r.Round,
			Status: r.Status, UpdatedAt: r.UpdatedAt,
		})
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

func TestTeamSpecialties(t *testing.T) {
	a, be := newTeamTestApp()
	be.cat.Specialties = []catalogSpecialty{{ID: 1, Name: "Аналитик"}, {ID: 2, Name: "Тестировщик"}}
	be.cat.Questions[0].SpecialtyIDs = []int64{2}
	be.cat.Questions[1].SpecialtyIDs = []int64{1, 2}
	be.cat.Questions[1].Links = []catalogLink{{Topic: 2, Subtopics: []int64{22}}}
	h := a.routes()
	for _, ids := range []string{"[]", "[1,1,1]", "[1,1,1,1,1]", "[1,1,1,9]"} {
		payload := fmt.Sprintf(`{"team_name":"Лето","team_size":4,"player_name":"Маша","specialty_ids":%s}`, ids)
		if code, out := do(t, h, "POST", "/api/team/games", "device-captain", payload); code != 400 {
			t.Fatalf("принят неверный состав %s: %d %v", ids, code, out)
		}
	}
	code, out := do(t, h, "POST", "/api/team/games", "device-captain",
		`{"team_name":"Лето","team_size":4,"player_name":"Маша","specialty_ids":[1,1,1,1]}`)
	if code != 200 {
		t.Fatalf("создание: %d %v", code, out)
	}
	g := a.team.games[out["id"].(string)]
	// Десять вопросов темы 1 не подходят, в том числе девять с непривязанной подтемой.
	if g.PoolSize != len(be.cat.Questions)-10 || slices.Contains(g.questionIDs(), be.cat.Questions[0].ID) ||
		!slices.Contains(g.questionIDs(), be.cat.Questions[1].ID) {
		t.Fatalf("выборка по специальностям: %d %v", g.PoolSize, g.questionIDs())
	}
	_, cat := do(t, h, "GET", "/api/team/catalog", "device-captain", "")
	if cat["last_team"] != nil || len(cat["games"].([]any)) != 1 || len(cat["specialties"].([]any)) != 2 {
		t.Fatalf("незавершённая партия в лобби: %v", cat)
	}
}

func TestTeamHistory(t *testing.T) {
	a, be := newTeamTestApp()
	h := a.routes()
	// У игрока две завершённые партии и более свежая незавершённая.
	for i, name := range []string{"Старая", "Последняя", "В процессе"} {
		g, _, now := newTestGame(t, 4)
		g.ID, g.TeamName = newGameID(), name
		g.Selection = teamSelection{SpecialtyIDs: []int64{1, 2, 2, 3}}
		g.addMember("user-device-guest", "Лиза", now)
		g.addMember("user-device-removed", "Бывший игрок", now).Removed = true
		g.UpdatedAt = now.Add(time.Duration(i+1) * time.Hour)
		if i < 2 {
			g.Phase, g.FinishedAt = phaseFinished, &g.UpdatedAt
			for _, r := range g.Rounds {
				r.Outcome = &teamOutcome{Success: name == "Последняя"}
			}
		}
		a.team.games[g.ID] = g
	}
	check := func() {
		t.Helper()
		code, cat := do(t, h, "GET", "/api/team/catalog", "device-guest", "")
		last, ok := cat["last_team"].(map[string]any)
		if code != 200 || !ok || last["team_name"] != "Последняя" || last["player_name"] != "Лиза" ||
			last["team_size"] != float64(4) || fmt.Sprint(last["specialty_ids"]) != "[1 2 2 3]" || len(cat["games"].([]any)) != 3 {
			t.Fatalf("настройки участника: %d %v", code, cat)
		}
		failed := map[string]bool{}
		for _, raw := range cat["games"].([]any) {
			g := raw.(map[string]any)
			failed[g["team_name"].(string)] = g["failed_round"] == true
		}
		if failed["Старая"] != true || failed["Последняя"] || failed["В процессе"] {
			t.Fatalf("проваленный раунд в истории: %v", cat["games"])
		}
		for _, dev := range []string{"device-other", "device-removed"} {
			_, cat := do(t, h, "GET", "/api/team/catalog", dev, "")
			if cat["last_team"] != nil || len(cat["games"].([]any)) != 0 {
				t.Fatalf("чужая история у %s: %v", dev, cat)
			}
		}
	}
	check()
	a.team.flush(context.Background())
	a.team = newTeamHub(be)
	check()
}

func TestHistoryFailedRoundFromStore(t *testing.T) {
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	g := &teamGame{
		ID: "g1", TeamName: "Альфа", Phase: phaseFinished, FinishedAt: &now,
		Members: []*teamMember{{UserID: "u1", Name: "Лиза"}}, RoundsWon: 5,
	}
	row, ok := g.historyRow("u1")
	if !ok || !row.FailedRound {
		t.Fatalf("история из базы с провалом: %+v", row)
	}
	g.RoundsWon = 6
	row, ok = g.historyRow("u1")
	if !ok || row.FailedRound {
		t.Fatalf("история из базы без провала: %+v", row)
	}
}

func TestRound6WaitsForAllHolders(t *testing.T) {
	g, rng, now := newTestGame(t, 4)
	capt := g.Members[0]
	var team []*teamMember
	team = append(team, capt)
	for i := 2; i <= 4; i++ {
		m, err := g.join(teamUser{ID: fmt.Sprintf("u%d", i)}, fmt.Sprintf("Игрок %d", i), now)
		if err != nil {
			t.Fatal(err)
		}
		team = append(team, m)
	}
	g.startRound(6, now, rng)
	holders := g.holders6()
	if len(holders) < 2 {
		t.Fatalf("раунд 6: хранителей %d", len(holders))
	}
	r := g.round()
	var correct, wrong []int
	for i, po := range r.Pool {
		if r.Questions[po.Q].Correct == po.O {
			correct = append(correct, i)
		} else if len(wrong) < 4 {
			wrong = append(wrong, i)
		}
	}
	first := holders[0]
	bad := append(slices.Clone(correct[:3]), wrong[0])
	for _, option := range bad {
		mustAct(t, g, first, teamAction{Type: "toggle", Option: option}, now, rng)
	}
	mustAct(t, g, first, teamAction{Type: "submit"}, now, rng)
	if g.Phase != phaseTask {
		t.Fatalf("раунд 6 закрылся после одного хранителя: %s", g.Phase)
	}
	if v := g.view(holders[1], now); len(v.Task.Selected) != 0 {
		t.Fatalf("второй хранитель видит чужой выбор: %v", v.Task.Selected)
	}
	for _, h := range holders[1:] {
		for _, option := range correct {
			mustAct(t, g, h, teamAction{Type: "toggle", Option: option}, now, rng)
		}
		last := h.ID == holders[len(holders)-1].ID
		mustAct(t, g, h, teamAction{Type: "submit", Confirm: last}, now, rng)
	}
	if g.Phase != phaseResult || g.round().Outcome.Success || !strings.Contains(g.round().Outcome.Reason, "разные") {
		t.Fatalf("разные наборы: фаза %s %+v", g.Phase, g.round().Outcome)
	}
}

func TestTeamBoardGroups(t *testing.T) {
	a, be := newTeamTestApp()
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)
	a.team.now = func() time.Time { return now }
	put := func(id, name, creator string, distance float64, rounds int) {
		be.saved[id] = teamRecord{
			ID: id, TeamName: name, CreatedBy: creator, Distance: distance, RoundsWon: rounds,
			MembersCount: 4, Round: 6, Status: phaseFinished, UpdatedAt: now,
		}
	}
	put("11111111-1111-4111-8111-111111111111", "Альфа", "user-a", 40, 3)
	put("22222222-2222-4222-8222-222222222222", "  альфа  ", "user-a", 90, 5)
	put("33333333-3333-4333-8333-333333333333", "Альфа", "user-b", 70, 4)
	put("44444444-4444-4444-8444-444444444444", "Бета", "user-a", 50, 3)
	put("55555555-5555-4555-8555-555555555555", "Гамма", "", 20, 2)
	put("66666666-6666-4666-8666-666666666666", "Гамма", "", 10, 1)

	rankings, err := a.team.board(context.Background(), "11111111-1111-4111-8111-111111111111", 20)
	if err != nil {
		t.Fatal(err)
	}
	rows := rankings.Teams
	if len(rows) != 5 {
		t.Fatalf("групп: %d %+v", len(rows), rows)
	}
	want := []struct {
		name     string
		distance float64
		games    int
		current  bool
	}{
		{"  альфа  ", 90, 2, true},
		{"Альфа", 70, 1, false},
		{"Бета", 50, 1, false},
		{"Гамма", 20, 1, false},
		{"Гамма", 10, 1, false},
	}
	for i, w := range want {
		got := rows[i]
		if got.Place != i+1 || got.TeamName != w.name || got.Distance != w.distance || got.Games != w.games || got.Current != w.current {
			t.Fatalf("место %d: %+v, ждали %+v", i+1, got, w)
		}
	}
}

func TestTeamBoardTotals(t *testing.T) {
	a, be := newTeamTestApp()
	now := time.Now()
	a.team.now = func() time.Time { return now }
	for i := 0; i < 20; i++ {
		id := fmt.Sprintf("record-%d", i)
		be.saved[id] = teamRecord{ID: id, TeamName: id, CreatedBy: "other", Distance: 100, Status: phaseFinished}
	}
	be.saved["a"] = teamRecord{ID: "a", TeamName: "Ёлки", CreatedBy: "lead", Distance: 60.1, Status: phaseFinished}
	be.saved["b"] = teamRecord{ID: "b", TeamName: "  елки ", CreatedBy: "lead", Distance: 10, UpdatedAt: now}
	be.saved["c"] = teamRecord{ID: "c", TeamName: "Ёлки", CreatedBy: "other", Distance: 30, Status: phaseFinished}
	be.saved["d"] = teamRecord{ID: "d", TeamName: "Ёлки", CreatedBy: "lead", Distance: 80, UpdatedAt: now.Add(-teamBoardRecent)}
	// Результат в памяти новее снимка b. Команда не входит в топ по рекорду.
	a.team.games["b"] = &teamGame{ID: "b", TeamName: "елки", CreatedBy: "lead", Distance: 50.2, UpdatedAt: now}
	code, data := do(t, a.routes(), "GET", "/api/team/leaderboard", "device-lead", "")
	if code != 200 {
		t.Fatal(code, data)
	}
	best, totals := data["teams"].([]any), data["totals"].([]any)
	if len(best) != 20 || len(totals) != 20 || best[0].(map[string]any)["distance"] != 100.0 {
		t.Fatalf("два независимых рейтинга: %v", data)
	}
	want := map[string]any{"place": 1.0, "team_name": "Ёлки", "distance": 110.3, "best_distance": 60.1, "games": 2.0}
	if !reflect.DeepEqual(totals[0], want) {
		t.Fatalf("лидер по сумме: %v, ждали %v", totals[0], want)
	}
}

func TestTeamBoardAllPages(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		cursor := strings.TrimPrefix(q.Get("id"), "gt.")
		var start int
		if cursor != "" {
			_, err := fmt.Sscanf(cursor, "%d", &start)
			if err != nil || start < 50 || start > 200 {
				t.Errorf("курсор: %v", q)
				http.Error(w, "bad cursor", 400)
				return
			}
		}
		if q.Get("order") != "id.asc" || q.Has("offset") || q.Get("limit") != "50" {
			t.Errorf("страница: %v", q)
		}
		var rows []teamBoardRow
		for i := start + 1; i <= min(start+50, 201); i++ {
			rows = append(rows, teamBoardRow{ID: fmt.Sprintf("%03d", i), TeamName: "Бета", CreatedBy: "lead", Distance: 1, Status: phaseFinished})
		}
		json.NewEncoder(w).Encode(rows)
	}))
	defer srv.Close()
	s, _ := newSupabase(srv.URL, "key")
	rankings, err := newTeamHub(teamSupabase{s}).board(context.Background(), "", 20)
	if err != nil || len(rankings.Totals) != 1 || rankings.Totals[0].Distance != 201 || rankings.Totals[0].Games != 201 {
		t.Fatalf("история длиннее 200 партий: %+v, ошибка %v", rankings, err)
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
