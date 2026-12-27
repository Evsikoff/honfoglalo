package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
)

// Данные для разметки подтемами. Программу запускает тот, у кого есть секретный ключ, поэтому
// она работает с таблицами напрямую, а не через функции редактора с их device_id. Что
// подтема относится к теме вопроса, проверяют внешние ключи (sql/008_subtopics.sql).

type topicRow struct {
	ID          int64   `json:"id"`
	Name        string  `json:"name"`
	Description *string `json:"description"`
}

type subtopicRow struct {
	ID          int64   `json:"id"`
	TopicID     int64   `json:"topic_id"`
	Name        string  `json:"name"`
	Description *string `json:"description"`
}

type specialtyRow struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// questionRow — строка представления editor_questions (sql/009_subtopics_editor.sql).
type questionRow struct {
	ID            int64        `json:"id"`
	Kind          string       `json:"kind"`
	Text          string       `json:"text"`
	Explanation   *string      `json:"explanation"`
	CorrectAnswer *string      `json:"correct_answer"`
	Answer        *json.Number `json:"answer"`
	TopicIDs      []int64      `json:"topic_ids"`
	SubtopicIDs   []int64      `json:"subtopic_ids"`
}

const questionColumns = "select=id,kind,text,explanation,correct_answer,answer,topic_ids,subtopic_ids"

func (s *supabase) selectRows(ctx context.Context, path string, rows any) error {
	data, err := s.request(ctx, http.MethodGet, path, nil, "")
	var de *dbError
	if errors.As(err, &de) && (de.Code == "42703" || de.Code == "42P01" || de.Code == "PGRST205") {
		if strings.HasPrefix(path, "specialties?") {
			return fmt.Errorf("%w. Выполните в Supabase скрипт sql/011_subtopic_specialties.sql", err)
		}
		// нет столбца или таблицы: в базе ещё нет подтем
		return fmt.Errorf("%w. Выполните в Supabase скрипты sql/008_subtopics.sql и sql/009_subtopics_editor.sql", err)
	}
	if err != nil {
		return err
	}
	if err := json.Unmarshal(data, rows); err != nil {
		return fmt.Errorf("неожиданный ответ базы: %.300s", data)
	}
	return nil
}

func (s *supabase) listTopics(ctx context.Context) ([]topicRow, error) {
	var rows []topicRow
	err := s.selectRows(ctx, "topics?select=id,name,description&order=id.asc", &rows)
	return rows, err
}

func (s *supabase) listSpecialties(ctx context.Context) ([]specialtyRow, error) {
	var rows []specialtyRow
	err := s.selectRows(ctx, "specialties?select=id,name&order=id.asc", &rows)
	return rows, err
}

func (s *supabase) listSubtopics(ctx context.Context, topicIDs []int64) ([]subtopicRow, error) {
	ids := make([]string, len(topicIDs))
	for i, id := range topicIDs {
		ids[i] = strconv.FormatInt(id, 10)
	}
	var rows []subtopicRow
	err := s.selectRows(ctx,
		"subtopics?select=id,topic_id,name,description&order=id.asc&topic_id=in.("+strings.Join(ids, ",")+")", &rows)
	return rows, err
}

// listQuestions читает все вопросы по частям: за один запрос Supabase отдаёт не больше
// 1000 строк, а может и меньше (настройка Max rows), поэтому идём до пустого ответа.
func (s *supabase) listQuestions(ctx context.Context) ([]questionRow, error) {
	var all []questionRow
	last := int64(0)
	for {
		var page []questionRow
		if err := s.selectRows(ctx, fmt.Sprintf("editor_questions?%s&id=gt.%d&order=id.asc&limit=%d", questionColumns, last, maxQuestionPage), &page); err != nil {
			return nil, err
		}
		if len(page) == 0 {
			return all, nil
		}
		all = append(all, page...)
		last = page[len(page)-1].ID
	}
}

// getQuestion возвращает nil, если вопроса уже нет.
func (s *supabase) getQuestion(ctx context.Context, id int64) (*questionRow, error) {
	var rows []questionRow
	if err := s.selectRows(ctx, fmt.Sprintf("editor_questions?%s&id=eq.%d", questionColumns, id), &rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, nil
	}
	return &rows[0], nil
}

// Второй результат — создали ли мы подтему сами. Чужие назначения не трогаем.
func (s *supabase) createSubtopic(ctx context.Context, topicID int64, name, description string) (subtopicRow, bool, error) {
	row := map[string]any{"topic_id": topicID, "name": name}
	if description != "" {
		row["description"] = description
	}
	body, err := json.Marshal(row)
	if err != nil {
		return subtopicRow{}, false, err
	}
	data, err := s.request(ctx, http.MethodPost, "subtopics?select=id,topic_id,name,description", body, "return=representation")
	var de *dbError
	if errors.As(err, &de) && de.Code == "23505" {
		subs, listErr := s.listSubtopics(ctx, []int64{topicID})
		if listErr != nil {
			return subtopicRow{}, false, listErr
		}
		for _, sub := range subs {
			if nameKey(sub.Name) == nameKey(name) {
				return sub, false, nil
			}
		}
	}
	if err != nil {
		return subtopicRow{}, false, err
	}
	var rows []subtopicRow
	if err := json.Unmarshal(data, &rows); err != nil || len(rows) != 1 {
		return subtopicRow{}, false, fmt.Errorf("неожиданный ответ базы: %.300s", data)
	}
	return rows[0], true, nil
}

func (s *supabase) linkSpecialties(ctx context.Context, subtopicID int64, specialties []specialtyRow) error {
	rows := make([]map[string]int64, len(specialties))
	for i, sp := range specialties {
		rows[i] = map[string]int64{"subtopic_id": subtopicID, "specialty_id": sp.ID}
	}
	body, err := json.Marshal(rows)
	if err != nil {
		return err
	}
	_, err = s.request(ctx, http.MethodPost, "subtopic_specialties", body, "resolution=ignore-duplicates,return=minimal")
	return err
}

// linkSubtopics добавляет вопросу подтемы одним запросом; уже привязанные пропускаются.
func (s *supabase) linkSubtopics(ctx context.Context, questionID int64, subs []subtopicRow) error {
	rows := make([]map[string]int64, len(subs))
	for i, sub := range subs {
		rows[i] = map[string]int64{"question_id": questionID, "topic_id": sub.TopicID, "subtopic_id": sub.ID}
	}
	body, err := json.Marshal(rows)
	if err != nil {
		return err
	}
	_, err = s.request(ctx, http.MethodPost, "question_subtopics", body, "resolution=ignore-duplicates,return=minimal")
	return err
}
