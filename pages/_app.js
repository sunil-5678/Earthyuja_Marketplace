import { SessionProvider } from "next-auth/react";
import Head from "next/head";
import "../styles.css";

export default function App({ Component, pageProps: { session, ...pageProps } }) {
  return (
    <SessionProvider session={session}>
      <Head>
        <title>Earthyuja</title>
      </Head>
      <Component {...pageProps} />
    </SessionProvider>
  );
}
