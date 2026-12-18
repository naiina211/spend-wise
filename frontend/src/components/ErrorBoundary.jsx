import { Component } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";

/** If a page crashes, show a way out instead of a blank screen. */
export class ErrorBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.error("Page crashed:", error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={() => window.location.reload()}>Reload page</Button>}>
        This page hit an unexpected problem. Reload to try again. Your data is safe.
      </Alert>
    );
  }
}
