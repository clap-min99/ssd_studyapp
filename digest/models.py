from django.conf import settings
from django.db import models
from django.utils import timezone


class DailyDigest(models.Model):
    """다이제스트 메일 하나 = 이 모델 하나. Gmail에서 가져온 원문 전체를 보관."""

    date = models.DateField(unique=True)
    subject = models.CharField(max_length=255)
    raw_text = models.TextField()
    parsed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-date"]

    def __str__(self) -> str:
        return f"{self.date} 다이제스트"


class Article(models.Model):
    """다이제스트 안의 기사 하나."""

    class Category(models.TextChoices):
        SSD = "ssd", "SSD/NAND"
        AUTOMOTIVE = "automotive", "자동차 SW"

    digest = models.ForeignKey(
        DailyDigest, on_delete=models.CASCADE, related_name="articles"
    )
    position = models.PositiveIntegerField()
    title = models.CharField(max_length=500)
    links = models.JSONField(default=list, blank=True)  # ["url1", "url2"]
    summary = models.TextField(blank=True)
    insight = models.TextField(blank=True)
    source_text = models.TextField(blank=True)  # 메일 원문 중 이 기사 부분 (OpenAI가 파싱 때 잘라줌)
    deep_dive = models.TextField(blank=True)  # 카드 상세에서 OpenAI가 만든 심화 해설 (한 번 만들면 캐시)
    category = models.CharField(max_length=20, choices=Category.choices)
    tags = models.ManyToManyField("Tag", blank=True) 

    class Meta:
        ordering = ["digest__date", "position"]
        constraints = [
            models.UniqueConstraint(fields=["digest", "position"], name="article_digest_position_unique"),
        ]

    def __str__(self) -> str:
        return f"[{self.get_category_display()}] {self.title}"

    def explain_input(self) -> tuple[str, str]:
        """AI 심화 해설에 넘길 (제목, 본문)."""
        return self.title, f"{self.summary}\n{self.insight}"


class LearningItem(models.Model):
    """기사가 없는 날 오는 보충 학습 콘텐츠, 또는 기사와 별개로 오는 개념 설명."""

    digest = models.ForeignKey(
        DailyDigest, on_delete=models.CASCADE, related_name="learning_items"
    )
    position = models.PositiveIntegerField()
    heading = models.CharField(max_length=300)
    body = models.TextField()
    source_text = models.TextField(blank=True)
    deep_dive = models.TextField(blank=True)
    tags = models.ManyToManyField("Tag", blank=True)

    class Meta:
        ordering = ["digest__date", "position"]
        constraints = [
            models.UniqueConstraint(fields=["digest", "position"], name="learningitem_digest_position_unique"),
        ]

    def __str__(self) -> str:
        return self.heading

    def explain_input(self) -> tuple[str, str]:
        return self.heading, self.body


class ConceptBookmark(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    item = models.ForeignKey(LearningItem, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "item"], name="concept_bookmark_user_item_unique"),
        ]


class Term(models.Model):
    """용어 사전. 처음 나온 다이제스트를 참조로 남겨서 출처를 추적한다."""

    term = models.CharField(max_length=200)
    meaning = models.TextField()
    relevance = models.TextField(blank=True)
    first_seen_digest = models.ForeignKey(
        DailyDigest, on_delete=models.SET_NULL, null=True, related_name="first_seen_terms"
    )
    # 같은 용어가 나중에 다시 나온 모든 다이제스트를 추적 (상세 팝업의 "관련 기사" 목록용)
    appeared_in = models.ManyToManyField(
        DailyDigest, related_name="mentioned_terms", blank=True
    )
    tags = models.ManyToManyField("Tag", related_name="terms", blank=True)

    class Meta:
        ordering = ["term"]
        unique_together = ["term"]  # 같은 용어가 여러 날 반복 등장해도 하나만 유지

    def __str__(self) -> str:
        return self.term


class ReviewRecord(models.Model):
    """유저 한 명이 용어 하나를 복습한 상태. 간격 반복(spaced repetition)의 핵심 모델.

    familiarity는 더 이상 Term에 붙지 않는다 — 같은 용어라도 사람마다 익숙한 정도가
    다르기 때문에, "누가·어떤 용어를·다음에 언제 복습해야 하는지"를 여기서 따로 관리한다.
    """

    FAMILIARITY_CHOICES = [
        ("new", "몰랐음"),
        ("familiar", "애매함"),
        ("mastered", "알았음"),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="review_records"
    )
    term = models.ForeignKey(
        Term, on_delete=models.CASCADE, related_name="review_records"
    )
    familiarity = models.CharField(
        max_length=20, choices=FAMILIARITY_CHOICES, default="new"
    )
    interval_days = models.PositiveIntegerField(default=1)
    next_review_date = models.DateField()
    last_reviewed_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ["user", "term"]
        ordering = ["next_review_date"]

    def __str__(self) -> str:
        return f"{self.user} · {self.term} · 다음 복습 {self.next_review_date}"

    def apply_answer(self, familiarity: str) -> None:
        """자기 채점 결과를 반영해서 다음 간격을 계산한다 (단순 배수 방식).

        - 몰랐음  -> 내일 다시 (간격 1일로 리셋)
        - 애매함  -> 2일 뒤 (간격 2일로 리셋)
        - 알았음  -> 기존 간격을 2배로 늘림 (최소 2일)
        """
        if familiarity == "new":
            self.interval_days = 1
        elif familiarity == "familiar":
            self.interval_days = 2
        elif familiarity == "mastered":
            self.interval_days = max(self.interval_days * 2, 2)

        self.familiarity = familiarity
        self.next_review_date = timezone.localdate() + timezone.timedelta(
            days=self.interval_days
        )


class Insight(models.Model):
    """다이제스트 하나 읽고 난 뒤의 내 생각. 유저당·다이제스트당 하나만 존재한다."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="insights"
    )
    digest = models.ForeignKey(
        DailyDigest, on_delete=models.CASCADE, related_name="insights"
    )
    text = models.TextField()
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ["user", "digest"]

    def __str__(self) -> str:
        return f"{self.user} · {self.digest} 인사이트"


class Question(models.Model):
    """추가로 공부할 질문. 다이제스트 하나당 여러 개 남길 수 있고, 해결 여부를 체크한다."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="questions"
    )
    digest = models.ForeignKey(
        DailyDigest, on_delete=models.CASCADE, related_name="questions"
    )
    text = models.TextField()
    resolved = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["resolved", "-created_at"]

    def __str__(self) -> str:
        return self.text[:50]


class DailyActivity(models.Model):
    """유저가 그 날 복습 활동을 했다는 기록 (날짜 하나당 하나). 스트릭 계산용.

    ReviewRecord는 용어별 '최신 상태'만 남기 때문에 "언제 활동했는지" 역사를
    따로 못 구한다 — 그래서 이 모델로 날짜 단위 활동 로그를 별도로 쌓는다.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="daily_activities"
    )
    date = models.DateField()

    class Meta:
        unique_together = ["user", "date"]
        ordering = ["-date"]

    def __str__(self) -> str:
        return f"{self.user} · {self.date}"

# digest/models.py
class ReviewPreferences(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    daily_goal = models.PositiveSmallIntegerField(default=10)


class ReviewSession(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="review_sessions")
    date = models.DateField()
    term_ids = models.JSONField(default=list)
    new_term_ids = models.JSONField(default=list)
    completed_ids = models.JSONField(default=list)
    scope = models.JSONField(default=dict)
    mode = models.CharField(max_length=10, default="written")

    class Meta:
        ordering = ["-id"]


class Tag(models.Model):
    """주제 태그. 커리큘럼 챕터 역할도 겸한다 — order가 0보다 크면 정해진 학습 순서가
    있는 '챕터'로 취급하고, 0이면 순서 없이 분류용으로만 쓰는 일반 태그로 남는다."""

    slug = models.SlugField(unique=True)
    name = models.CharField(max_length=50)
    description = models.CharField(max_length=200)
    category = models.CharField(max_length=20, choices=[('ssd', 'SSD'), ('automotive', '자동차'), ('foundations', '컴퓨터 구조 기초'), ('firmware', '펌웨어 동작 원리')])
    order = models.PositiveIntegerField(default=0)
    prerequisite = models.ForeignKey(
        "self", on_delete=models.SET_NULL, null=True, blank=True, related_name="next_chapters"
    )
    lesson_body = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["order", "id"]

    def __str__(self) -> str:
        return self.name


class Lesson(models.Model):
    """챕터(Tag) 하나를 구성하는 하위 레슨. 챕터가 깊어질수록 이 단위로 쪼갠다."""

    chapter = models.ForeignKey(Tag, on_delete=models.CASCADE, related_name="lessons")
    order = models.PositiveIntegerField()
    title = models.CharField(max_length=200)
    body = models.TextField()

    class Meta:
        ordering = ["chapter", "order"]
        unique_together = ["chapter", "order"]

    def __str__(self) -> str:
        return f"{self.chapter.name} {self.order}. {self.title}"


class InterviewCompany(models.Model):
    """면접 준비용 기업. 계정별로 따로 관리한다 (개인 답변이 다른 계정에 노출되지 않도록)."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="interview_companies")
    name = models.CharField(max_length=100)
    role = models.CharField(max_length=100, blank=True)  # 지원 직무
    interview_date = models.DateField(null=True, blank=True)
    note = models.TextField(blank=True)  # 면접 직전 숫자·주의사항 메모
    order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["order", "id"]
        constraints = [
            models.UniqueConstraint(fields=["user", "name"], name="interview_company_user_name_unique"),
        ]

    def __str__(self) -> str:
        return self.name


class InterviewQuestion(models.Model):
    """면접 예상 질문과 내 답변. company가 비어 있으면 모든 기업 공통 질문."""

    class Rating(models.TextChoices):
        RETRY = "retry", "다시"
        OK = "ok", "보통"
        GOOD = "good", "잘함"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="interview_questions")
    company = models.ForeignKey(
        InterviewCompany, on_delete=models.CASCADE, null=True, blank=True, related_name="questions"
    )
    category = models.CharField(max_length=60, blank=True)
    question = models.TextField()
    answer = models.TextField(blank=True)
    tip = models.TextField(blank=True)  # 핵심 구조·주의사항
    starred = models.BooleanField(default=False)
    order = models.PositiveIntegerField(default=0)
    practice_count = models.PositiveIntegerField(default=0)
    last_rating = models.CharField(max_length=10, choices=Rating.choices, blank=True)
    last_practiced_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["order", "id"]

    def __str__(self) -> str:
        return self.question[:50]
