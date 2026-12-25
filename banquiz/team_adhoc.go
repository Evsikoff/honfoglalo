package main

import (
	"slices"
	"time"
)

// Ищем во всей выборке до раздачи остальным раундам. Общие числа
// рассматриваем, только если ни одна пара с профильным числом не подошла.
func reserveAdHocPair(easy, numbers []*catalogQuestion) error {
	if len(easy) == 0 {
		return invalid("Для Ad-hoc нужен простой вопрос с вариантами. Измените состав команды")
	}
	for _, common := range []bool{false, true} {
		for i, q := range easy {
			for j, n := range numbers {
				if (len(n.SpecialtyIDs) == 0) != common {
					continue
				}
				if len(q.SpecialtyIDs) == 0 {
					if slices.ContainsFunc(q.Links, func(a catalogLink) bool {
						return slices.ContainsFunc(n.Links, func(b catalogLink) bool { return a.Topic == b.Topic })
					}) {
						continue
					}
				} else if slices.ContainsFunc(q.SpecialtyIDs, func(id int64) bool { return slices.Contains(n.SpecialtyIDs, id) }) {
					continue
				}
				easy[0], easy[i] = q, easy[0]
				numbers[0], numbers[j] = n, numbers[0]
				return nil
			}
		}
	}
	return invalid("Для Ad-hoc не нашлось пары. Нужен числовой вопрос другой специальности или общий, а к общему вопросу — число из другой темы. Измените состав команды")
}

const defaultNumberSeconds = 10

func (g *teamGame) numberDuration() time.Duration {
	if g.NumberSeconds <= 0 {
		return defaultNumberSeconds * time.Second // старый снимок с уже начатым отсчётом
	}
	return time.Duration(g.NumberSeconds) * time.Second
}

func (g *teamGame) adHocRound() bool { return g.AdHoc && g.Round == 1 }

// Сбор и ответ оцениваются независимо. Опоздание не мешает продолжать игру.
type teamGather struct {
	Deadline time.Time `json:"deadline"`
	OnTime   bool      `json:"on_time"`
}

const gatherWindow = 24 * time.Hour

func (g *teamGame) restoreGather() {
	// У старых незавершённых партий точное время ответа не сохранялось.
	if g.Phase == phaseGather && g.Gather == nil {
		g.Gather = &teamGather{Deadline: g.UpdatedAt.Add(gatherWindow), OnTime: len(g.active()) >= g.TeamSize}
	}
}

func (g *teamGame) checkGather(now time.Time) {
	if g.Gather == nil || g.Gather.OnTime || !now.Before(g.Gather.Deadline) || g.Phase != phaseGather {
		return
	}
	if g.teamTogether(now) {
		g.Gather.OnTime = true
		g.dirty = true
	}
}

func (g *teamGame) teamTogether(now time.Time) bool {
	online := g.onlineCount(now)
	return online >= g.TeamSize && online == len(g.active())
}

func (g *teamGame) roundHistory(now time.Time) []historyView {
	history := make([]historyView, 0, g.Round)
	for _, rr := range g.Rounds[:g.Round] {
		if o := rr.Outcome; o != nil {
			history = append(history, historyView{
				Round: rr.No, Success: o.Success, Pending: o.Success && !o.Calibrated, Gained: o.Gained,
				GatherFailed: rr.No == 1 && g.Gather != nil && !g.Gather.OnTime && !now.Before(g.Gather.Deadline),
			})
		}
	}
	return history
}

func (g *teamGame) onlineCount(now time.Time) int {
	n := 0
	for _, m := range g.Members {
		if !m.Removed && m.isOnline(now) {
			n++
		}
	}
	return n
}

func (g *teamGame) checkAdHocAction(m *teamMember, a teamAction, now time.Time) error {
	switch a.Type {
	case "answer", "start_stage", "next", "remove":
		if m.UserID != g.CreatedBy {
			return conflict("Это действие доступно только тимлиду")
		}
		if a.Type == "remove" && g.Phase != phaseGather && g.Phase != phaseResult {
			return conflict("Сейчас нельзя менять состав команды")
		}
	case "estimate":
		return g.checkTimedEstimate(m, now)
	}
	return nil
}

// Дедлайн хранится в снимке партии. Даже если все закрыли вкладки,
// расчёт произойдёт один раз, с нулями за пропущенные ответы.
func (g *teamGame) timedCalibration() bool {
	return g.Phase == phaseCalibration && g.round().Deadline != nil
}

func (g *teamGame) checkTimedEstimate(m *teamMember, now time.Time) error {
	if !g.timedCalibration() {
		return nil
	}
	r := g.round()
	if !now.Before(*r.Deadline) {
		return conflict("Время ответа истекло")
	}
	if _, ok := r.Estimates[m.ID]; ok {
		return conflict("Ответ уже принят")
	}
	return nil
}

func (g *teamGame) expireAdHoc(now time.Time) {
	if g.Phase != phaseCalibration {
		return
	}
	r := g.round()
	if r.Deadline == nil || now.Before(*r.Deadline) {
		return
	}
	missed := make(map[int]bool)
	for _, m := range g.active() {
		if _, ok := r.Estimates[m.ID]; !ok {
			r.Estimates[m.ID] = 0
			missed[m.ID] = true
		}
	}
	g.checkCalibration()
	for i, score := range r.Outcome.Scores {
		r.Outcome.Scores[i].TimedOut = missed[score.MemberID]
	}
	g.touch(now)
}

// Вызывается под h.mu при запуске этапа и при восстановлении из базы.
func (h *teamHub) armAdHoc(g *teamGame) {
	if g.Phase != phaseCalibration || g.round().Deadline == nil {
		return
	}
	now := h.now()
	left := g.round().Deadline.Sub(now)
	if left <= 0 {
		g.expireAdHoc(now)
		return
	}
	time.AfterFunc(left, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		g.expireAdHoc(h.now())
	})
}
