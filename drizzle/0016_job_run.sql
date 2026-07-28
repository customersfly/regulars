CREATE TABLE "job_run" (
	"job" text PRIMARY KEY NOT NULL,
	"last_success_at" timestamp with time zone NOT NULL,
	"alerted_at" timestamp with time zone,
	"recovered_from" timestamp with time zone
);
