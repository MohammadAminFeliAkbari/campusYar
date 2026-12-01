-- Normalize legacy status values while preserving all request rows.
CREATE TYPE "RequestStatus_new" AS ENUM ('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CANCELED');

ALTER TABLE "MaintenanceRequest" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "MaintenanceRequest"
  ALTER COLUMN "status" TYPE "RequestStatus_new"
  USING (CASE
    WHEN "status"::text = 'CANCELLED' THEN 'CANCELED'
    WHEN "status"::text = 'CLOSED' THEN 'RESOLVED'
    ELSE "status"::text
  END)::"RequestStatus_new";

ALTER TABLE "MaintenanceRequest" ALTER COLUMN "status" SET DEFAULT 'OPEN';
DROP TYPE "RequestStatus";
ALTER TYPE "RequestStatus_new" RENAME TO "RequestStatus";
