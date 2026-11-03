import { Component, Suspense, type ReactNode } from "react";
import { Spinner } from "./Spinner";

export class ScreenLoader extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed)
      return (
        <div role="alert">
          <p>Could not load this screen.</p>
          <button onClick={() => window.location.reload()}>Reload</button>
        </div>
      );
    return <Suspense fallback={<Spinner label="Loading" large />}>{this.props.children}</Suspense>;
  }
}
