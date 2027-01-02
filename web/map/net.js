// One more try for a request whose connection dropped, so a moment without signal does not leave a visitor
// on the error screen. fetch() reports a network failure as a TypeError ("Failed to fetch", "Load failed");
// an HTTP status such as 404 is an answer, and asking again would get the same one.
export async function retryOnce(request, pause = 1000) {
  try {
    return await request();
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    await new Promise((resolve) => setTimeout(resolve, pause));
    return request();
  }
}
