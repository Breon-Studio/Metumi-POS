ALTER TABLE "products" ADD COLUMN "tax_type" text DEFAULT 'B' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "etims_class_code" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "etims_status" text DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "etims_invoice_no" integer;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "etims_data" jsonb;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "etims_refund" jsonb;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "etims_error" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "etims_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "skus" ADD COLUMN "etims_item_code" text;--> statement-breakpoint
ALTER TABLE "skus" ADD COLUMN "etims_registered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_etims_invoice_no_unique" UNIQUE("etims_invoice_no");--> statement-breakpoint
ALTER TABLE "skus" ADD CONSTRAINT "skus_etims_item_code_unique" UNIQUE("etims_item_code");