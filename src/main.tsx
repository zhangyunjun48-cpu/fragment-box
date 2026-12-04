import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Provider } from './state';
import { App } from './App';
import './styles.css';
class Boundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="fatal">
        <h1>碎片匣暂时无法显示</h1>
        <p>已保存的数据仍在。刷新页面后重试。</p>
        <button className="button" onClick={() => location.reload()}>
          重新载入
        </button>
      </main>
    ) : (
      this.props.children
    );
  }
}
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Boundary>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <Provider>
          <App />
        </Provider>
      </BrowserRouter>
    </Boundary>
  </React.StrictMode>,
);
