-- CreateEnum
CREATE TYPE "ChairmanVideoSource" AS ENUM ('FILE', 'URL');

-- AlterTable
ALTER TABLE "chairman_videos" ALTER COLUMN "filename" DROP NOT NULL,
ADD COLUMN "source_type" "ChairmanVideoSource" NOT NULL DEFAULT 'FILE',
ADD COLUMN "source_url" TEXT;

-- AlterTable
ALTER TABLE "students" ADD COLUMN "chairman_video_url" TEXT;
