import React from 'react';
import { reportError } from '../lib/errorReport.js';

// (2026-12-25) Sahifa chizilmay qolsa, oq ekran emas, tushunarli yozuv chiqadi.
export default class ErrorScreen extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(err) { reportError(err); }

  componentDidUpdate(prev) { if (this.state.failed && prev.page !== this.props.page) this.setState({ failed: false }); }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="card" style={{ maxWidth: 520 }}>
        <h3 style={{ marginTop: 0 }}>Bu sahifa ochilmadi</h3>
        <p>Xato yozib olindi. Sahifani qayta oching, yana chiqsa Posway ustasiga ayting. Boshqa bo'limlar ishlayveradi.</p>
        <button type="button" className="btn" onClick={() => window.location.reload()}>Qayta ochish</button>
      </div>
    );
  }
}
