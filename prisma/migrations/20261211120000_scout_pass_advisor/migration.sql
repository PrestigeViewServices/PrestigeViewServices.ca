-- Scout, the snow event advisor (/admin/pass-advisor).
-- Additive only: six new tables (all named Snow*) and their indexes. No
-- existing table, column or row is changed, and nothing here points at an
-- existing table (no foreign keys).

-- Settings, one row per key. Key "config" holds every rule the owner can edit.
CREATE TABLE "SnowSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "SnowSetting_pkey" PRIMARY KEY ("key")
);

-- One request to one weather source, whether it worked or not.
CREATE TABLE "SnowWeatherPull" (
    "id" TEXT NOT NULL,
    "feed" TEXT NOT NULL,
    "town" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "status" INTEGER,
    "ms" INTEGER NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "error" TEXT,
    "data" JSONB,

    CONSTRAINT "SnowWeatherPull_pkey" PRIMARY KEY ("id")
);

-- A snow depth measured at the yard.
CREATE TABLE "SnowMeasurement" (
    "id" TEXT NOT NULL,
    "town" TEXT NOT NULL,
    "cm" DOUBLE PRECISION NOT NULL,
    "measuredAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SnowMeasurement_pkey" PRIMARY KEY ("id")
);

-- One run of the rules engine.
CREATE TABLE "SnowPlanRun" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "trigger" TEXT NOT NULL,
    "stormId" TEXT,
    "plan" JSONB NOT NULL,
    "outlooks" JSONB NOT NULL,
    "change" JSONB NOT NULL,
    "words" JSONB NOT NULL,
    "official" JSONB NOT NULL,
    "observation" JSONB,
    "signature" JSONB NOT NULL,
    "material" BOOLEAN NOT NULL,

    CONSTRAINT "SnowPlanRun_pkey" PRIMARY KEY ("id")
);

-- One snow event, from the first plan to the closing review.
CREATE TABLE "SnowStorm" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "shadow" BOOLEAN NOT NULL,
    "state" JSONB NOT NULL,
    "dispatch" JSONB,
    "publishedAt" TIMESTAMP(3),
    "actual" JSONB,
    "review" JSONB,
    "costCents" INTEGER,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SnowStorm_pkey" PRIMARY KEY ("id")
);

-- A crew member's "I read it" for one version of a storm's dispatch.
CREATE TABLE "SnowDispatchAck" (
    "id" TEXT NOT NULL,
    "stormId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "crewMemberId" TEXT NOT NULL,
    "memberName" TEXT NOT NULL,
    "crewName" TEXT NOT NULL,
    "ackAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SnowDispatchAck_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SnowWeatherPull_feed_town_fetchedAt_idx" ON "SnowWeatherPull"("feed", "town", "fetchedAt");

CREATE INDEX "SnowMeasurement_measuredAt_idx" ON "SnowMeasurement"("measuredAt");

CREATE INDEX "SnowPlanRun_createdAt_idx" ON "SnowPlanRun"("createdAt");

CREATE INDEX "SnowPlanRun_stormId_idx" ON "SnowPlanRun"("stormId");

CREATE INDEX "SnowStorm_status_idx" ON "SnowStorm"("status");

CREATE INDEX "SnowStorm_startAt_idx" ON "SnowStorm"("startAt");

CREATE UNIQUE INDEX "SnowDispatchAck_stormId_version_crewMemberId_key" ON "SnowDispatchAck"("stormId", "version", "crewMemberId");
