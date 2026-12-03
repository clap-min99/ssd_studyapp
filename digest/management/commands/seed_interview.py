import json
from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from digest.models import InterviewCompany, InterviewQuestion


class Command(BaseCommand):
    help = (
        "면접 질문 JSON을 지정한 계정에만 넣는다. 개인 답변이라 공용 시드가 아니다.\n"
        "같은 기업·같은 질문은 내용만 갱신하고, 직접 추가한 질문과 연습 기록은 건드리지 않는다."
    )

    def add_arguments(self, parser):
        parser.add_argument("file", help="질문 JSON 경로 (예: private/interview_seed.json)")
        parser.add_argument("--username", required=True)

    @transaction.atomic
    def handle(self, *args, file, username, **kwargs):
        try:
            user = get_user_model().objects.get(username=username)
        except get_user_model().DoesNotExist as exc:
            raise CommandError(f"계정을 찾을 수 없습니다: {username}") from exc
        data = json.loads(Path(file).read_text(encoding="utf-8"))

        created = updated = 0
        for index, company_data in enumerate(data["companies"], start=1):
            # 기업 하나만 담은 파일로 추가해도 질문 순서가 다른 기업과 겹치지 않도록 지정한 order를 쓴다.
            company_order = company_data.get("order", index)
            company, _ = InterviewCompany.objects.update_or_create(
                user=user, name=company_data["name"],
                defaults={
                    "role": company_data.get("role", ""),
                    "interview_date": company_data.get("interview_date"),
                    "note": company_data.get("note", ""),
                    "order": company_order,
                },
            )
            for order, q in enumerate(company_data["questions"], start=1):
                _, was_created = InterviewQuestion.objects.update_or_create(
                    user=user, company=company, question=q["question"],
                    defaults={
                        "category": q.get("category", ""),
                        "answer": q.get("answer", ""),
                        "tip": q.get("tip", ""),
                        "starred": q.get("starred", False),
                        "order": company_order * 1000 + order,
                    },
                )
                created += was_created
                updated += not was_created
        self.stdout.write(self.style.SUCCESS(
            f"{username}: 기업 {len(data['companies'])}곳, 질문 {created}개 추가 · {updated}개 갱신"
        ))
