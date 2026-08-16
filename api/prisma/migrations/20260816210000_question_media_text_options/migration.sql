-- Migrate legacy image_mcq → single_mcq / multiple_mcq by correct-option count
UPDATE "questions" q
SET "type" = CASE
  WHEN (
    SELECT COUNT(*)::int
    FROM "question_options" o
    WHERE o."question_id" = q."id" AND o."is_correct" = true
  ) > 1 THEN 'multiple_mcq'::"QuestionType"
  ELSE 'single_mcq'::"QuestionType"
END
WHERE q."type" = 'image_mcq';

-- Point stored upload paths at the media folder
UPDATE "questions"
SET "image_path" = replace("image_path", '/uploads/questions/', '/media/questions/')
WHERE "image_path" LIKE '/uploads/questions/%';

-- Answer options are text-only
ALTER TABLE "question_options" DROP COLUMN IF EXISTS "image_path";

-- Rebuild QuestionType without image_mcq
CREATE TYPE "QuestionType_new" AS ENUM ('single_mcq', 'multiple_mcq');
ALTER TABLE "questions" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "questions"
  ALTER COLUMN "type" TYPE "QuestionType_new"
  USING ("type"::text::"QuestionType_new");
DROP TYPE "QuestionType";
ALTER TYPE "QuestionType_new" RENAME TO "QuestionType";
