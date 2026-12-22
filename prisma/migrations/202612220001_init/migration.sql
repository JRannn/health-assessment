-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('female', 'male');

-- CreateEnum
CREATE TYPE "PrimaryGoal" AS ENUM ('lose_weight', 'maintain_weight', 'gain_weight');

-- CreateEnum
CREATE TYPE "SecondaryGoal" AS ENUM ('improve_posture', 'build_strength', 'boost_energy', 'better_sleep', 'healthy_diet');

-- CreateEnum
CREATE TYPE "ActivityLevel" AS ENUM ('sedentary', 'light', 'moderate', 'active', 'very_active');

-- CreateEnum
CREATE TYPE "AssessmentStatus" AS ENUM ('in_progress', 'completed');

-- CreateEnum
CREATE TYPE "BmiCategory" AS ENUM ('underweight', 'normal', 'overweight', 'obese');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('active', 'canceled');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('succeeded');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "questionnaire_version" SMALLINT NOT NULL DEFAULT 1,
    "status" "AssessmentStatus" NOT NULL DEFAULT 'in_progress',
    "version" INTEGER NOT NULL DEFAULT 1,
    "primary_goal" "PrimaryGoal",
    "secondary_goals" "SecondaryGoal"[] DEFAULT ARRAY[]::"SecondaryGoal"[],
    "gender" "Gender",
    "age" SMALLINT,
    "height_cm" DECIMAL(5,1),
    "current_weight_kg" DECIMAL(5,1),
    "target_weight_kg" DECIMAL(5,1),
    "activity_level" "ActivityLevel",
    "extra_answers" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "submitted_at" TIMESTAMPTZ(3),

    CONSTRAINT "assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "results" (
    "id" UUID NOT NULL,
    "assessment_id" UUID NOT NULL,
    "algorithm_version" TEXT NOT NULL,
    "bmi" DECIMAL(5,2) NOT NULL,
    "bmi_category" "BmiCategory" NOT NULL,
    "bmr_kcal" INTEGER NOT NULL,
    "tdee_kcal" INTEGER NOT NULL,
    "daily_kcal" INTEGER NOT NULL,
    "daily_adjustment_kcal" INTEGER NOT NULL,
    "estimated_weekly_rate_kg" DECIMAL(4,2) NOT NULL,
    "weight_change_kg" DECIMAL(5,1) NOT NULL,
    "duration_days" INTEGER,
    "target_date" DATE,
    "computed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "result_curve_points" (
    "result_id" UUID NOT NULL,
    "day_offset" INTEGER NOT NULL,
    "on_date" DATE NOT NULL,
    "weight_kg" DECIMAL(5,2) NOT NULL,

    CONSTRAINT "result_curve_points_pkey" PRIMARY KEY ("result_id","day_offset")
);

-- CreateTable
CREATE TABLE "plans" (
    "code" VARCHAR(32) NOT NULL,
    "name" TEXT NOT NULL,
    "duration_days" INTEGER NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "payment_events" (
    "id" UUID NOT NULL,
    "event_id" VARCHAR(64) NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_code" VARCHAR(32) NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'mock',
    "status" "PaymentStatus" NOT NULL DEFAULT 'succeeded',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_code" VARCHAR(32) NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'active',
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "payment_event_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE INDEX "assessments_user_id_created_at_idx" ON "assessments"("user_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "results_assessment_id_key" ON "results"("assessment_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_events_event_id_key" ON "payment_events"("event_id");

-- CreateIndex
CREATE INDEX "payment_events_user_id_created_at_idx" ON "payment_events"("user_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "payment_events_id_user_id_plan_code_key" ON "payment_events"("id", "user_id", "plan_code");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_payment_event_id_key" ON "subscriptions"("payment_event_id");

-- CreateIndex
CREATE INDEX "subscriptions_user_id_status_expires_at_idx" ON "subscriptions"("user_id", "status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_payment_event_id_user_id_plan_code_key" ON "subscriptions"("payment_event_id", "user_id", "plan_code");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "results" ADD CONSTRAINT "results_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "result_curve_points" ADD CONSTRAINT "result_curve_points_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "results"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_plan_code_fkey" FOREIGN KEY ("plan_code") REFERENCES "plans"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_code_fkey" FOREIGN KEY ("plan_code") REFERENCES "plans"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_payment_event_id_user_id_plan_code_fkey" FOREIGN KEY ("payment_event_id", "user_id", "plan_code") REFERENCES "payment_events"("id", "user_id", "plan_code") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX assessments_one_in_progress_per_user
  ON assessments (user_id) WHERE status = 'in_progress';

ALTER TABLE assessments
  ADD CONSTRAINT assessments_age_range            CHECK (age IS NULL OR age BETWEEN 18 AND 100),
  ADD CONSTRAINT assessments_height_range         CHECK (height_cm IS NULL OR height_cm BETWEEN 90 AND 243),
  ADD CONSTRAINT assessments_current_weight_range CHECK (current_weight_kg IS NULL OR current_weight_kg BETWEEN 25 AND 300),
  ADD CONSTRAINT assessments_target_weight_range  CHECK (target_weight_kg IS NULL OR target_weight_kg BETWEEN 25 AND 300),
  ADD CONSTRAINT assessments_version_positive     CHECK (version >= 1),
  ADD CONSTRAINT assessments_completed_has_time   CHECK ((status = 'completed') = (submitted_at IS NOT NULL));

ALTER TABLE result_curve_points
  ADD CONSTRAINT curve_day_offset_non_negative CHECK (day_offset >= 0),
  ADD CONSTRAINT curve_weight_range            CHECK (weight_kg BETWEEN 25 AND 300);

ALTER TABLE plans
  ADD CONSTRAINT plans_duration_positive CHECK (duration_days > 0),
  ADD CONSTRAINT plans_price_non_negative CHECK (price_cents >= 0);

ALTER TABLE subscriptions
  ADD CONSTRAINT subscriptions_window_valid CHECK (expires_at > starts_at);

ALTER TABLE assessments
  ALTER COLUMN secondary_goals SET NOT NULL,
  ADD CONSTRAINT secondary_limit CHECK (cardinality(secondary_goals) <= 3 AND array_position(secondary_goals,NULL) IS NULL),
  ADD CONSTRAINT revision_positive CHECK (questionnaire_version > 0),
  ADD CONSTRAINT extra_object CHECK (jsonb_typeof(extra_answers) = 'object'),
  ADD CONSTRAINT maintenance_target CHECK (primary_goal IS DISTINCT FROM 'maintain_weight'
    OR target_weight_kg IS NOT DISTINCT FROM current_weight_kg),
  ADD CONSTRAINT completed_answers CHECK (status <> 'completed' OR
    num_nonnulls(primary_goal,gender,age,height_cm,current_weight_kg,target_weight_kg,activity_level) = 7);

ALTER TABLE payment_events ADD CONSTRAINT nonnegative_amount CHECK (amount_cents >= 0);
ALTER TABLE results
  ADD CONSTRAINT result_duration CHECK ((duration_days IS NULL AND target_date IS NULL)
    OR (duration_days IS NOT NULL AND duration_days BETWEEN 1 AND 728 AND target_date IS NOT NULL)),
  ADD CONSTRAINT adjustment_matches CHECK (daily_adjustment_kcal = daily_kcal - tdee_kcal);
