export function fail(res, status, error) {
  return res.status(status).json({ error });
}

export function badRequest(res, error) {
  return fail(res, 400, error);
}

export function serverError(res, error) {
  console.error(error);
  return fail(res, 500, "The request could not be completed.");
}
