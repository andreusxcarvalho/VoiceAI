import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const library = sqliteTable("library", {
  id: text("id").primaryKey(),
  createdAt: text("created_at").notNull(),
  source: text("source", { enum: ["phone", "xiao"] }).notNull(),
  kind: text("kind", { enum: ["look", "memory"] }).notNull(),
  label: text("label"),
  caption: text("caption"),
  prompt: text("prompt"),
}, (table) => [index("library_created_at_id").on(table.createdAt, table.id)]);
