import { createMemoryDb } from "@/lib/db";
import { runDbContract } from "./db-contract";

runDbContract("memory", () => createMemoryDb());
