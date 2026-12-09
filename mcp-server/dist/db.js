import mysql from "mysql2/promise";
import dotenv from "dotenv";
import path from "node:path";
dotenv.config({ path: path.resolve(process.cwd(), "../php-api/.env") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });
export const pool = mysql.createPool({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASS || "",
    database: process.env.DB_NAME || "tutorforge_ai",
    waitForConnections: true,
    connectionLimit: 10,
});
