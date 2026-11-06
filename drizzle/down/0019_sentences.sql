-- Down of 0019_sentences: the language library's sentences (spec 019). Sentences are authored data; once any exist a
-- rollback past 0019 needs --allow-data-loss (their registry rows go with 0017's down).
-- guard: table sentences
DROP TABLE "sentences";
