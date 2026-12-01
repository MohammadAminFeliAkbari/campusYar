process.env.DATABASE_URL ??= "postgresql://campusyar:campusyar_dev_password@localhost:5432/campusyar_db?schema=public";
process.env.JWT_SECRET ??= "test-jwt-secret-with-at-least-32-characters-long";
