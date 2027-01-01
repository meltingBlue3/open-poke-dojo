import { Component, type ErrorInfo, type ReactNode } from "react";
import { UiIcon } from "@open-poke-dojo/ui";
import { formatBuildLabel } from "../buildInfo";
import { ISSUES_URL } from "./shell/AboutModal";
import styles from "./ErrorBoundary.module.css";

interface ErrorBoundaryProps {
  children: ReactNode;
  onResetToHome?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error is captured by the boundary UI; never leak internal state into user text.
  }

  private handleReturnHome = () => {
    this.setState({ hasError: false });
    this.props.onResetToHome?.();
  };

  override render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className={styles.wrap} role="alert" data-testid="app-error-boundary">
        <div className={styles.card}>
          <span className={styles.icon} aria-hidden="true">
            <UiIcon name="alert-circle" size={26} />
          </span>
          <h1>页面遇到意外错误</h1>
          <p>
            当前界面未能正常渲染，你可以刷新页面或返回主页继续使用。你的云端卡组与对局进度不受影响。
          </p>
          <div className={styles.actions}>
            <button
              type="button"
              className="btn btn-y"
              data-testid="error-boundary-reload-btn"
              onClick={() => window.location.reload()}
            >
              刷新页面
            </button>
            {this.props.onResetToHome && (
              <button
                type="button"
                className="btn btn-line"
                data-testid="error-boundary-home-btn"
                onClick={this.handleReturnHome}
              >
                返回主页
              </button>
            )}
          </div>
          <a href={ISSUES_URL} target="_blank" rel="noopener noreferrer" className={styles.link}>
            <UiIcon name="github" size={14} />
            <span>前往 GitHub 提交问题反馈</span>
            <UiIcon name="external-link" size={12} />
          </a>
          <p className={styles.buildMeta} data-testid="error-boundary-build-meta">
            {formatBuildLabel()}
          </p>
        </div>
      </div>
    );
  }
}
