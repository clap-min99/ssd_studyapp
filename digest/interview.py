"""면접 준비: 기업별 예상 질문·내 답변 관리와 모의 면접 연습 기록.

모든 데이터는 계정별로 분리된다. 다른 계정의 기업·질문은 조회·수정할 수 없다.
"""
from django.db import transaction
from django.db.models import Count
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import InterviewCompany, InterviewQuestion


class InterviewCompanySerializer(serializers.ModelSerializer):
    question_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = InterviewCompany
        fields = ["id", "name", "role", "interview_date", "note", "order", "question_count"]

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("기업 이름을 입력해 주세요.")
        user = self.context["request"].user
        duplicates = InterviewCompany.objects.filter(user=user, name=value)
        if self.instance:
            duplicates = duplicates.exclude(pk=self.instance.pk)
        if duplicates.exists():
            raise serializers.ValidationError("이미 같은 이름의 기업이 있어요.")
        return value


class InterviewQuestionSerializer(serializers.ModelSerializer):
    company = serializers.PrimaryKeyRelatedField(
        queryset=InterviewCompany.objects.none(), allow_null=True, required=False
    )

    class Meta:
        model = InterviewQuestion
        fields = [
            "id", "company", "category", "question", "answer", "tip", "starred", "order",
            "practice_count", "last_rating", "last_practiced_at", "updated_at",
        ]
        read_only_fields = ["practice_count", "last_rating", "last_practiced_at", "updated_at"]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            self.fields["company"].queryset = InterviewCompany.objects.filter(user=request.user)

    def validate_question(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("질문을 입력해 주세요.")
        return value

    def validate_category(self, value):
        return value.strip()


class PracticeSerializer(serializers.Serializer):
    rating = serializers.ChoiceField(choices=InterviewQuestion.Rating.choices)


class FeedbackSerializer(serializers.Serializer):
    answer = serializers.CharField(max_length=4000)


class InterviewCompanyViewSet(viewsets.ModelViewSet):
    """GET/POST /api/interview/companies/, PATCH/DELETE /api/interview/companies/{id}/"""

    serializer_class = InterviewCompanySerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return InterviewCompany.objects.filter(user=self.request.user).annotate(question_count=Count("questions"))

    def perform_create(self, serializer):
        last = InterviewCompany.objects.filter(user=self.request.user).order_by("-order").first()
        serializer.save(user=self.request.user, order=(last.order + 1) if last else 1)


class InterviewQuestionViewSet(viewsets.ModelViewSet):
    """질문 CRUD + 모의 면접 자기 평가(practice)·AI 피드백(feedback).

    GET /api/interview/questions/?company=<id>|common  (생략하면 전체)
    """

    serializer_class = InterviewQuestionSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = InterviewQuestion.objects.filter(user=self.request.user)
        company = self.request.query_params.get("company")
        if company == "common":
            qs = qs.filter(company__isnull=True)
        elif company:
            qs = qs.filter(company_id=company if company.isdigit() else -1)
        return qs

    def perform_create(self, serializer):
        with transaction.atomic():
            last = InterviewQuestion.objects.filter(user=self.request.user).order_by("-order").first()
            serializer.save(user=self.request.user, order=(last.order + 1) if last else 1)

    @action(detail=True, methods=["post"])
    def practice(self, request, pk=None):
        question = self.get_object()
        serializer = PracticeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        question.practice_count += 1
        question.last_rating = serializer.validated_data["rating"]
        question.last_practiced_at = timezone.now()
        question.save(update_fields=["practice_count", "last_rating", "last_practiced_at", "updated_at"])
        return Response(self.get_serializer(question).data)

    @action(detail=True, methods=["post"])
    def feedback(self, request, pk=None):
        question = self.get_object()
        serializer = FeedbackSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        answer = serializer.validated_data["answer"].strip()
        if not answer:
            return Response({"detail": "답변을 입력해 주세요."}, status=400)

        from fetcher.openai_parser import check_interview_answer

        try:
            result = check_interview_answer(question.question, question.answer, question.tip, answer)
        except Exception as e:
            return Response({"detail": f"AI 피드백 중 오류가 발생했습니다: {e}"}, status=502)
        return Response(result)
