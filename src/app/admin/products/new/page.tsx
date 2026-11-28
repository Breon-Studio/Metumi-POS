import { Card, PageHeader } from "@/components/ui";
import { ProductForm } from "../ProductForm";
import { createProduct } from "../actions";

export const metadata = { title: "New product" };

export default function NewProduct() {
  return (
    <>
      <PageHeader eyebrow="Catalogue" title="New product" sub="Create it, then add sizes and (for tinted paint) bases." />
      <Card><ProductForm action={createProduct} /></Card>
    </>
  );
}
