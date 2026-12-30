-- CreateTable
CREATE TABLE "sign_in_limits" (
    "scope" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "resets_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sign_in_limits_pkey" PRIMARY KEY ("scope","key_hash")
);

-- CreateIndex
CREATE INDEX "sign_in_limits_resets_at_idx" ON "sign_in_limits"("resets_at");
