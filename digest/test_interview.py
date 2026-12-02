import json
import tempfile
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from digest.models import InterviewCompany, InterviewQuestion


class InterviewApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = get_user_model().objects.create_user(username="me", password="password")
        self.other = get_user_model().objects.create_user(username="other", password="password")
        self.company = InterviewCompany.objects.create(user=self.user, name="TNSAI", order=1)
        self.other_company = InterviewCompany.objects.create(user=self.other, name="TNSAI", order=1)
        self.q = InterviewQuestion.objects.create(user=self.user, company=self.company, question="지원동기?", answer="광학")
        self.other_q = InterviewQuestion.objects.create(user=self.other, company=self.other_company, question="비밀")

    def test_anonymous_is_rejected(self):
        for url in ("/api/interview/companies/", "/api/interview/questions/"):
            self.assertIn(self.client.get(url).status_code, (401, 403))

    def test_lists_are_account_scoped(self):
        self.client.force_authenticate(self.user)
        companies = self.client.get("/api/interview/companies/").json()
        self.assertEqual([(c["name"], c["question_count"]) for c in companies], [("TNSAI", 1)])
        questions = self.client.get("/api/interview/questions/").json()
        self.assertEqual([q["question"] for q in questions], ["지원동기?"])
        self.assertEqual(self.client.get(f"/api/interview/questions/{self.other_q.pk}/").status_code, 404)
        self.assertEqual(self.client.delete(f"/api/interview/companies/{self.other_company.pk}/").status_code, 404)

    def test_create_question_rejects_other_users_company(self):
        self.client.force_authenticate(self.user)
        res = self.client.post("/api/interview/questions/", {"company": self.other_company.pk, "question": "Q"}, format="json")
        self.assertEqual(res.status_code, 400)
        res = self.client.post("/api/interview/questions/", {"company": None, "question": " 공통 질문 ", "answer": "A"}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["question"], "공통 질문")
        common = self.client.get("/api/interview/questions/?company=common").json()
        self.assertEqual([q["question"] for q in common], ["공통 질문"])
        scoped = self.client.get(f"/api/interview/questions/?company={self.company.pk}").json()
        self.assertEqual([q["question"] for q in scoped], ["지원동기?"])

    def test_duplicate_company_name_is_rejected_per_account(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.post("/api/interview/companies/", {"name": "TNSAI"}, format="json").status_code, 400)
        self.assertEqual(self.client.post("/api/interview/companies/", {"name": "마키나락스"}, format="json").status_code, 201)

    def test_practice_records_rating(self):
        self.client.force_authenticate(self.user)
        res = self.client.post(f"/api/interview/questions/{self.q.pk}/practice/", {"rating": "retry"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual((res.json()["practice_count"], res.json()["last_rating"]), (1, "retry"))
        self.assertEqual(self.client.post(f"/api/interview/questions/{self.q.pk}/practice/", {"rating": "x"}, format="json").status_code, 400)

    def test_feedback_uses_prepared_answer(self):
        self.client.force_authenticate(self.user)
        fake = {"verdict": "ok", "strengths": "좋아요", "improvements": "근거 보강"}
        with patch("fetcher.openai_parser.check_interview_answer", return_value=fake) as mocked:
            res = self.client.post(f"/api/interview/questions/{self.q.pk}/feedback/", {"answer": "광학 때문"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), fake)
        mocked.assert_called_once_with("지원동기?", "광학", "", "광학 때문")

    def test_deleting_company_removes_its_questions(self):
        self.company.delete()
        self.assertFalse(InterviewQuestion.objects.filter(user=self.user).exists())


class SeedInterviewTests(TestCase):
    def test_seed_is_idempotent_and_keeps_practice_history(self):
        user = get_user_model().objects.create_user(username="me", password="password")
        data = {"companies": [{"name": "TNSAI", "role": "AI", "note": "숫자", "questions": [
            {"category": "지원동기", "question": "왜 지원?", "answer": "A1", "starred": True},
            {"question": "PatchCore?", "answer": "B"},
        ]}]}
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
        call_command("seed_interview", f.name, username="me", stdout=StringIO())
        q = InterviewQuestion.objects.get(question="왜 지원?")
        q.practice_count = 3
        q.save()
        data["companies"][0]["questions"][0]["answer"] = "A2"
        with open(f.name, "w", encoding="utf-8") as f2:
            json.dump(data, f2, ensure_ascii=False)
        call_command("seed_interview", f.name, username="me", stdout=StringIO())
        q.refresh_from_db()
        self.assertEqual((q.answer, q.practice_count, q.starred), ("A2", 3, True))
        self.assertEqual(InterviewQuestion.objects.filter(user=user).count(), 2)
