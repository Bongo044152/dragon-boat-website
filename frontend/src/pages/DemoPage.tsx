import { useState } from 'react';
import { VideoPicker } from '../components/VideoPicker';

export function DemoPage() {
  const [inputFile, setInputFile] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);

  return (
    <main className="shell workspace">
      <h1>室內龍舟划槳 Demo</h1>
      <section className="panel" aria-labelledby="input-heading">
        <div className="section-heading">
          <h2 id="input-heading">影片分析</h2>
          <div className="submit-row">
            <span id="analysis-availability">分析功能尚未實作</span>
            <button type="button" className="button button-primary" aria-describedby="analysis-availability" disabled={!inputFile || confirmed} onClick={() => setConfirmed(true)}>
              上傳並分析
            </button>
          </div>
        </div>
        <VideoPicker file={inputFile} confirmed={confirmed} onSelect={(file) => {
          setInputFile(file);
          setConfirmed(false);
        }} />
        <section className="result-section" aria-labelledby="result-heading">
          <h3 id="result-heading">分析結果</h3>
          <p>軌跡影片會在分析完成後顯示於此。</p>
        </section>
      </section>
    </main>
  );
}
