-- STOP by phone number. Add-only: a new table, nothing existing is changed or dropped.
CREATE TABLE "CrmSmsOptOut" (
    "phone" TEXT NOT NULL,
    "optedOut" BOOLEAN NOT NULL DEFAULT true,
    "source" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmSmsOptOut_pkey" PRIMARY KEY ("phone")
);

-- Carry over STOPs already in the inbox: for each number, its latest incoming
-- STOP or START text decides (a STOP wins a tie). Only numbers whose latest one was STOP are added.
-- The words match classifyInbound in lib/crm/message-shared.ts.
INSERT INTO "CrmSmsOptOut" ("phone", "optedOut", "source", "changedAt")
SELECT "address", true, 'Replied STOP by text', "createdAt"
FROM (
    SELECT DISTINCT ON (m."address") m."address", m."createdAt", m."word"
    FROM (
        SELECT "address", "createdAt",
               regexp_replace(regexp_replace(lower(btrim("body")), '[.!?,[:space:]]+$', ''), '^[[:space:]"'']+', '') AS "word"
        FROM "CrmMessage"
        WHERE "direction" = 'in' AND "channel" = 'sms' AND "address" IS NOT NULL
    ) m
    WHERE m."word" IN ('stop', 'stopall', 'unsubscribe', 'cancel', 'end', 'quit', 'arret', 'arrêt', 'start', 'unstop')
    -- When a STOP and a START share the same time, the STOP wins (false sorts before true).
    ORDER BY m."address", m."createdAt" DESC, (m."word" IN ('start', 'unstop')) ASC
) latest
WHERE latest."word" NOT IN ('start', 'unstop');
