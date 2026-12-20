package main

import (
	"encoding/json"
	"math/rand/v2"
	"testing"
	"time"
)

func TestAdHocPair(t *testing.T) {
	profile := &catalogQuestion{SpecialtyIDs: []int64{1, 2}}
	different := &catalogQuestion{SpecialtyIDs: []int64{3}}
	shared := &catalogQuestion{SpecialtyIDs: []int64{2, 4}}
	common := &catalogQuestion{Links: []catalogLink{{Topic: 1}, {Topic: 2}}}
	other := &catalogQuestion{Links: []catalogLink{{Topic: 3}}}
	overlap := &catalogQuestion{Links: []catalogLink{{Topic: 2}, {Topic: 3}}}
	for _, tt := range []struct {
		name           string
		choice, number []*catalogQuestion
		wantQ, wantN   *catalogQuestion
	}{
		{"all specialties count", []*catalogQuestion{profile}, []*catalogQuestion{shared, different}, profile, different},
		{"try next easy before common number", []*catalogQuestion{profile, different}, []*catalogQuestion{common, shared}, different, shared},
		{"common fallback", []*catalogQuestion{profile}, []*catalogQuestion{shared, common}, profile, common},
		{"general needs different topic", []*catalogQuestion{common}, []*catalogQuestion{overlap, other}, common, other},
		{"same topic", []*catalogQuestion{common}, []*catalogQuestion{overlap}, nil, nil},
		{"shared role", []*catalogQuestion{profile}, []*catalogQuestion{shared}, nil, nil},
		{"only hard", nil, []*catalogQuestion{different}, nil, nil},
	} {
		t.Run(tt.name, func(t *testing.T) {
			err := reserveAdHocPair(tt.choice, tt.number)
			if (tt.wantQ == nil) != (err != nil) || err == nil && (tt.choice[0] != tt.wantQ || tt.number[0] != tt.wantN) {
				t.Fatalf("unexpected pair or error: %v", err)
			}
		})
	}
}

func adHocGame(t *testing.T) (*teamGame, *rand.Rand, time.Time) {
	t.Helper()
	g, rng, now := newTestGame(t, 4)
	g.AdHoc = true
	g.Selection = teamSelection{SpecialtyIDs: []int64{1, 1, 1, 2}}
	return g, rng, now
}

func TestAdHocFailure(t *testing.T) {
	g, rng, now := adHocGame(t)
	lead := g.Members[0]
	guest := g.addMember("guest", "Игрок", now)
	wrong := teamAction{Type: "answer", Option: (g.round().Questions[0].Correct + 1) % 4}
	if g.view(guest, now).Task != nil || g.act(guest, wrong, now, rng) == nil {
		t.Fatal("первый выбор доступен гостю")
	}
	mustAct(t, g, lead, wrong, now, rng)
	v := g.view(lead, now)
	if g.FinishedAt == nil || v.Phase != phaseFinished || v.Result.Success || v.Restart == nil || len(v.Restart.SpecialtyIDs) != 4 || g.view(guest, now).Restart != nil {
		t.Fatal("после ошибки только тимлид может запустить новую партию тем же составом")
	}
	if g.act(lead, teamAction{Type: "next"}, now, rng) == nil {
		t.Fatal("можно продолжить проигранную партию")
	}
}

func TestAdHocGatherAndDeadline(t *testing.T) {
	g, rng, now := adHocGame(t)
	lead := g.Members[0]
	r := g.round()
	mustAct(t, g, lead, teamAction{Type: "answer", Option: r.Questions[0].Correct}, now, rng)
	asked := map[int64]bool{}
	g.markAsked(asked)
	if g.Phase != phaseGather || asked[r.Calibration.ID] || g.view(lead, now).Calibration != nil {
		t.Fatal("число открыто до сбора команды")
	}
	start := teamAction{Type: "start_stage"}
	if g.act(lead, start, now, rng) == nil {
		t.Fatal("нет команды")
	}
	guest := g.addMember("u2", "Даша", now)
	g.addMember("u3", "Коля", now)
	last := g.addMember("u4", "Саша", now)
	mustAct(t, g, guest, teamAction{Type: "ready"}, now, rng)
	if !g.view(lead, now).Members[1].Ready || g.act(guest, start, now, rng) == nil {
		t.Fatal("права игрока или готовность")
	}
	last.lastSeen = now.Add(-time.Minute)
	if g.act(lead, start, now, rng) == nil {
		t.Fatal("не все в сети")
	}
	last.lastSeen = now
	mustAct(t, g, lead, start, now, rng)
	g.markAsked(asked)
	if !asked[r.Calibration.ID] || guest.Ready || g.view(guest, now.Add(time.Second)).Calibration.RemainingMS != 9000 {
		t.Fatal("неверное начало отсчёта")
	}
	if _, err := g.join(teamUser{ID: "u5"}, "Новый", now); err == nil {
		t.Fatal("изменился состав во время отсчёта")
	}
	answer := teamAction{Type: "estimate", Value: value(1024)}
	mustAct(t, g, lead, answer, now, rng)
	if g.act(lead, answer, now, rng) == nil {
		t.Fatal("повторная отправка")
	}
	mustAct(t, g, guest, teamAction{Type: "estimate", Value: value(0)}, now, rng)
	mustAct(t, g, g.Members[2], teamAction{Type: "estimate", Value: value(512)}, now, rng)
	end := now.Add(10 * time.Second)
	if g.act(last, answer, end, rng) == nil {
		t.Fatal("ответ после сигнала")
	}
	state, err := json.Marshal(g)
	if err != nil {
		t.Fatal(err)
	}
	restored := new(teamGame)
	if err = json.Unmarshal(state, restored); err != nil {
		t.Fatal(err)
	}
	if err = restored.restore(end); err != nil {
		t.Fatal(err)
	}
	hub := &teamHub{now: func() time.Time { return end }}
	hub.armAdHoc(restored)
	restored.expireAdHoc(end.Add(time.Second))
	v := restored.view(restored.Members[1], end)
	if v.Phase != phaseResult || v.Distance != 37.5 || v.Result.S != 37.5 || len(v.Result.Scores) != 4 ||
		!v.Result.Scores[3].TimedOut || v.Result.Scores[3].Answer != 0 || v.Result.Scores[1].TimedOut {
		t.Fatalf("сбой расчёта после восстановления: %+v", v.Result)
	}
	next := teamAction{Type: "next"}
	if restored.act(restored.Members[1], next, end, rng) == nil {
		t.Fatal("игрок запустил раунд")
	}
	mustAct(t, restored, restored.Members[1], teamAction{Type: "ready"}, end, rng)
	mustAct(t, restored, restored.Members[0], next, end, rng)
	if restored.Round != 2 || restored.adHocRound() {
		t.Fatal("не начался раунд 2")
	}
}

func TestAdHocEarlyResult(t *testing.T) {
	g, rng, now := adHocGame(t)
	lead := g.Members[0]
	mustAct(t, g, lead, teamAction{Type: "answer", Option: g.round().Questions[0].Correct}, now, rng)
	for _, id := range []string{"a", "b", "c"} {
		g.addMember(id, id, now)
	}
	mustAct(t, g, lead, teamAction{Type: "start_stage"}, now, rng)
	for _, m := range g.Members {
		mustAct(t, g, m, teamAction{Type: "estimate", Value: value(1024)}, now, rng)
	}
	if g.Phase != phaseResult || g.Distance != 100 {
		t.Fatal("результат не появился сразу после последнего ответа")
	}
	g.expireAdHoc(now.Add(time.Minute))
	if g.Distance != 100 {
		t.Fatal("повторное начисление")
	}
}
