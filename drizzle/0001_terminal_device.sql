ALTER TABLE "terminals" ADD COLUMN "device_key_hash" text;--> statement-breakpoint
ALTER TABLE "terminals" ADD COLUMN "last_seen_at" timestamp with time zone;