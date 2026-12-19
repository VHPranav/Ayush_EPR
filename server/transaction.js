// Hold JSON responses until the database commit succeeds. A failed audit insert
// must roll back the clinical change and return an error, never a success response.
// A route that answers with a file sets req.sendAfterCommit to the body (and its headers), sent only after the commit.
export const transactional = (pool, handler) => async (req, res, next) => {
  let client;
  try { client = await pool.connect(); }
  catch (error) {
    if (req.file?.path) await (await import('node:fs/promises')).unlink(req.file.path).catch(() => {});
    return next(error);
  }
  const json = res.json;
  let body, hasResponse = false;
  res.json = value => { body = value; hasResponse = true; return res; };
  req.db = client;
  try {
    await client.query('BEGIN');
    await handler(req, res, client);
    const file = req.sendAfterCommit;
    if (!hasResponse && file === undefined) throw new Error('Transactional route did not produce a response');
    // req.rollbackOnly: a dry run (e.g. "would this booking fit?") answers but keeps nothing.
    const rollback = (res.statusCode >= 400 && !req.commitOnError) || !!req.rollbackOnly;
    await client.query(rollback ? 'ROLLBACK' : 'COMMIT');
    if (rollback) await req.onRollback?.();
    res.json = json;
    return hasResponse ? res.json(body) : res.send(file);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    await req.onRollback?.();
    res.json = json;
    next(error);
  } finally {
    delete req.db;
    res.json = json;
    client.release();
  }
};
