CREATE TABLE "deals" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"badge" text,
	"description" text DEFAULT '' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"in_store" boolean DEFAULT true NOT NULL,
	"on_web" boolean DEFAULT true NOT NULL,
	"kind" text NOT NULL,
	"value" integer NOT NULL,
	"min_qty" numeric DEFAULT 1 NOT NULL,
	"scope" text DEFAULT 'all' NOT NULL,
	"target_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sku_price_tiers" (
	"id" serial PRIMARY KEY NOT NULL,
	"sku_id" integer NOT NULL,
	"min_qty" numeric NOT NULL,
	"price" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sale_lines" ADD COLUMN "list_price" integer;--> statement-breakpoint
ALTER TABLE "sale_lines" ADD COLUMN "price_rule" text;--> statement-breakpoint
ALTER TABLE "sale_lines" ADD COLUMN "price_note" text;--> statement-breakpoint
ALTER TABLE "sale_lines" ADD COLUMN "deal_id" integer;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sku_price_tiers" ADD CONSTRAINT "sku_price_tiers_sku_id_skus_id_fk" FOREIGN KEY ("sku_id") REFERENCES "public"."skus"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deals_window_idx" ON "deals" USING btree ("starts_at","ends_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sku_price_tiers_uq" ON "sku_price_tiers" USING btree ("sku_id","min_qty");--> statement-breakpoint
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
UPDATE "sale_lines" SET "list_price" = "unit_price" WHERE "list_price" IS NULL;