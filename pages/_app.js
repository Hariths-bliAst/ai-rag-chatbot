import Head from "next/head";
import "../styles/globals.css";

export default function App({ Component, pageProps }) {
  return (
    <>
      <Head>
        <title>DocuChat RAG — Multimodal Document Assistant</title>
        <meta
          name="description"
          content="Upload PDFs, run pgvector cosine search, and stream grounded multimodal answers with inline citations."
        />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>
      <Component {...pageProps} />
    </>
  );
}
