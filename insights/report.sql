SELECT day, sum(CASE WHEN kind='open' THEN total ELSE 0 END) AS opens,
 sum(CASE WHEN kind='start' THEN total ELSE 0 END) AS starts,
 sum(CASE WHEN kind='listen' THEN total ELSE 0 END) AS listens
FROM daily WHERE day>=date('now','-29 days') GROUP BY day ORDER BY day DESC;

SELECT track, sum(CASE WHEN kind='start' THEN total ELSE 0 END) AS starts,
 sum(CASE WHEN kind='listen' THEN total ELSE 0 END) AS listens
FROM daily WHERE track<>'' AND day>=date('now','-29 days')
GROUP BY track ORDER BY listens DESC,starts DESC;
