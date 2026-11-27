CREATE TYPE "public"."ledger_kind" AS ENUM('charge', 'payment', 'adjustment');--> statement-breakpoint
ALTER TYPE "public"."payment_method" ADD VALUE 'credit' BEFORE 'mpesa_stk';--> statement-breakpoint
CREATE TABLE "customer_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"kind" "ledger_kind" NOT NULL,
	"amount" integer NOT NULL,
	"sale_id" uuid,
	"method" text,
	"reference" text,
	"note" text,
	"user_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"email" text,
	"company" text,
	"notes" text,
	"preferred_method" text,
	"mpesa_phone" text,
	"credit_allowed" boolean DEFAULT false NOT NULL,
	"credit_limit" integer DEFAULT 0 NOT NULL,
	"last_purchase_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_phone_unique" UNIQUE("phone")
);
--> statement-breakpoint
ALTER TABLE "sale_lines" ADD COLUMN "unit_cost" integer;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "customer_id" integer;--> statement-breakpoint
ALTER TABLE "customer_ledger" ADD CONSTRAINT "customer_ledger_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_ledger" ADD CONSTRAINT "customer_ledger_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_ledger_customer_idx" ON "customer_ledger" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "customer_ledger_sale_idx" ON "customer_ledger" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "customers_name_idx" ON "customers" USING btree ("name");--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Past sales had no cost snapshot; use the SKU's current buying price where one is set.
UPDATE "sale_lines" l SET "unit_cost" = k."cost" FROM "skus" k WHERE k."id" = l."sku_id" AND l."unit_cost" IS NULL AND k."cost" IS NOT NULL;
