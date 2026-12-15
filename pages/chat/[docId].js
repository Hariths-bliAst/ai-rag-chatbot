import React from "react";
import { useRouter } from "next/router";
import WorkspaceLayout from "../../components/WorkspaceLayout";

const ChatDocPage = () => {
  const router = useRouter();
  const { docId } = router.query;
  const normalizedDocId = typeof docId === "string" ? docId : null;

  return <WorkspaceLayout initialDocId={normalizedDocId} />;
};

export default ChatDocPage;
