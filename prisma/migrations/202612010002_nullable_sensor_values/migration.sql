-- Sensor readings may be absent on devices or in imported telemetry. Preserve rows and existing values.
ALTER TABLE "Telemetry"
  ALTER COLUMN "batteryLevel" DROP NOT NULL,
  ALTER COLUMN "temperatureC" DROP NOT NULL;
