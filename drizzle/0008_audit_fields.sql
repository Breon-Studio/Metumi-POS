ALTER TABLE "sale_lines" ADD COLUMN "tax_type" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "voided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "voided_by" integer;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
UPDATE "sale_lines" l SET "tax_type" = coalesce(p."tax_type", 'B') FROM "skus" k JOIN "products" p ON p."id" = k."product_id" WHERE k."id" = l."sku_id" AND l."tax_type" IS NULL;--> statement-breakpoint
UPDATE "sales" s SET "voided_at" = coalesce((SELECT min(m."created_at") FROM "stock_movements" m WHERE m."sale_id" = s."id" AND m."reason" IN ('sale_void', 'web_order_cancel')), s."updated_at") WHERE s."status" IN ('voided', 'cancelled') AND s."voided_at" IS NULL;
