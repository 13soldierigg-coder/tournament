'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, GitBranch, Trophy } from 'lucide-react';
import type { MockEvent } from '@/data/mockTournaments';
import type { Match, Team } from './engine';
import { buildEventDiagram, type DiagramBracketNode } from './diagram';
import s from './competition.module.css';

type Props = {
  event: MockEvent;
  teams: Team[];
  matches: Match[];
  isDraftPlan?: boolean;
  en: boolean;
  onSelectMatch: (matchId: string) => void;
};

export default function EventDiagramView({
  event,
  teams,
  matches,
  isDraftPlan = false,
  en,
  onSelectMatch,
}: Props) {
  const tr = (vi: string, eng: string) => (en ? eng : vi);
  const [open, setOpen] = useState(true);

  const diagram = useMemo(
    () => buildEventDiagram({ event, teams, matches, en }),
    [event, teams, matches, en]
  );

  if (
    diagram.groups.length === 0 &&
    (!diagram.bracket || diagram.bracket.rounds.length === 0) &&
    !diagram.roundRobin
  ) {
    return null;
  }

  const formatSubtitle =
    event.format === 'group_knockout'
      ? tr('Vòng bảng → Nhánh loại trực tiếp', 'Group Stage → Knockout Bracket')
      : event.format === 'round_robin'
        ? tr('Vòng tròn tính điểm · Bảng đối đầu', 'Round-Robin · Head-to-Head Matrix')
        : tr('Cây nhánh loại trực tiếp', 'Knockout Elimination Tree');

  const renderBracketNode = (
    node: DiagramBracketNode,
    hasIncoming: boolean,
    hasOutgoing: boolean
  ) => {
    const canJump = node.isRealMatch && !node.bye;
    const nodeHeaderText = node.bye
      ? tr('Miễn đấu', 'Bye')
      : node.status === 'in_progress'
        ? tr('Trực tiếp', 'Live')
        : node.status === 'completed'
          ? tr('Đã xong', 'Final')
          : node.court && node.vnTime
            ? `${tr('Sân ', 'Court ')}${node.court} · ${node.vnTime}`
            : node.status === 'projected'
              ? tr('Dự kiến', 'Projected')
              : tr('Chờ xếp', 'Pending');

    const cardInner = (
      <>
        <div className={s.bracketCardHead}>
          <span>#{node.matchNumber}</span>
          <small data-live={node.status === 'in_progress' ? 'true' : undefined}>
            {nodeHeaderText}
          </small>
        </div>

        {[node.sideA, node.sideB].map((side, idx) => (
          <div
            key={idx}
            className={s.bracketSlot}
            data-win={side.isWinner ? 'true' : undefined}
            data-bye={side.isBye ? 'true' : undefined}
          >
            <div className={s.bracketSlotMain}>
              {side.seed ? <b className={s.bracketSeed}>#{side.seed}</b> : null}
              <div className={s.bracketNames}>
                <span data-placeholder={side.isPlaceholder ? 'true' : undefined}>{side.name}</span>
                {side.hint && <small>{side.hint}</small>}
              </div>
            </div>
            {(side.scores.length > 0 || side.livePoints !== undefined) && (
              <div className={s.bracketScores}>
                {side.scores.map((sc, sIdx) => (
                  <b key={sIdx}>{sc}</b>
                ))}
                {side.livePoints !== undefined && (
                  <strong className={s.bracketLivePt}>{side.livePoints}</strong>
                )}
              </div>
            )}
          </div>
        ))}
      </>
    );

    return (
      <div
        key={node.id}
        className={s.bracketNodeWrap}
        data-in={hasIncoming ? 'true' : undefined}
        data-out={hasOutgoing ? 'true' : undefined}
      >
        {canJump ? (
          <button
            type="button"
            className={`${s.bracketCard} ${s.bracketCardBtn}`}
            data-live={node.status === 'in_progress' ? 'true' : undefined}
            onClick={() => onSelectMatch(node.id)}
          >
            {cardInner}
          </button>
        ) : (
          <div
            className={s.bracketCard}
            data-projected={node.status === 'projected' ? 'true' : undefined}
          >
            {cardInner}
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      className={s.panel}
      aria-label={tr(`Sơ đồ thi đấu ${event.nameVi}`, `Tournament diagram ${event.nameEn}`)}
    >
      <div className={s.autoHead}>
        <div>
          <h2>
            <GitBranch size={18} />
            <span>
              {tr('Sơ đồ thi đấu · ', 'Diagram · ')}
              {en ? event.nameEn : event.nameVi}
            </span>
          </h2>
          <p className={s.autoSub}>
            {formatSubtitle}
            {isDraftPlan ? tr(' (Bản nháp bốc thăm)', ' (Draft draw)') : ''}
          </p>
        </div>

        <button
          type="button"
          className={s.autoToggleBtn}
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          <span>{open ? tr('Thu gọn sơ đồ', 'Collapse') : tr('Mở sơ đồ', 'Expand')}</span>
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      </div>

      {open && (
        <div className={s.diagramStack}>
          {diagram.groups.length > 0 && (
            <div className={s.poolGrid}>
              {diagram.groups.map((pool) => (
                <article key={pool.group} className={s.poolCard}>
                  <div className={s.poolCardHead}>
                    <strong>
                      {tr('Bảng ', 'Group ')}
                      {pool.group}
                    </strong>
                    <span>
                      {pool.completedMatches}/{pool.totalMatches} {tr('trận', 'matches')}
                    </span>
                  </div>

                  <table className={s.poolTable}>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>{tr('Đội / VĐV', 'Team')}</th>
                        <th>{tr('Trận', 'P')}</th>
                        <th>{tr('Thắng', 'W')}</th>
                        <th>+/-</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pool.standings.map((row) => (
                        <tr key={row.entryId} data-qual={row.qualification ?? undefined}>
                          <td>{row.rank}</td>
                          <td>
                            <div className={s.poolTeamCell}>
                              <span>
                                {row.seed ? `#${row.seed} ` : ''}
                                {row.entryName}
                              </span>
                              {row.qualification === 'direct' && (
                                <em className={s.qualBadge}>{tr('Vào nhánh', 'Qualifies')}</em>
                              )}
                              {row.qualification === 'contender' && (
                                <em className={s.qualContendBadge}>
                                  {tr('Xét nhì', 'Runner-up pool')}
                                </em>
                              )}
                            </div>
                          </td>
                          <td>{row.matchesPlayed}</td>
                          <td>{row.matchesWon}</td>
                          <td>
                            {row.pointDifference > 0
                              ? `+${row.pointDifference}`
                              : row.pointDifference}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className={s.poolMatches}>
                    {pool.matches.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={s.poolMatchRow}
                        onClick={() => onSelectMatch(m.id)}
                      >
                        <span className={s.poolMatchNum}>#{m.number}</span>
                        <span className={s.poolMatchPair}>
                          <b data-win={m.winnerSide === 'a' ? 'true' : undefined}>{m.teamAName}</b>
                          {' vs '}
                          <b data-win={m.winnerSide === 'b' ? 'true' : undefined}>{m.teamBName}</b>
                        </span>
                        <small data-live={m.status === 'in_progress' ? 'true' : undefined}>
                          {m.scoreText
                            ? m.scoreText
                            : m.court && m.vnTime
                              ? `${tr('S', 'C')}${m.court} · ${m.vnTime}`
                              : tr('Chưa xếp', 'TBD')}
                        </small>
                      </button>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}

          {diagram.bracket && diagram.bracket.rounds.length > 0 && (
            <div className={s.bracketSection}>
              <div className={s.bracketSectionHead}>
                <h3>{tr('Nhánh loại trực tiếp', 'Knockout Bracket')}</h3>
                <span className={diagram.bracket.isProjected ? s.projBadge : s.officialBadge}>
                  {diagram.bracket.isProjected
                    ? tr('Dự kiến theo kết quả bảng', 'Projected from group standings')
                    : tr('Nhánh chính thức', 'Official bracket')}
                </span>
              </div>

              <div className={s.bracketTrack}>
                {diagram.bracket.rounds.map((round, roundIdx) => {
                  const totalRounds = diagram.bracket!.rounds.length;
                  const hasIncoming = roundIdx > 0;
                  const hasPairs = round.nodes.length >= 2 && roundIdx < totalRounds - 1;
                  const isFinalCol = roundIdx === totalRounds - 1;

                  const pairs: (typeof round.nodes)[] = [];
                  if (hasPairs) {
                    for (let i = 0; i < round.nodes.length; i += 2) {
                      pairs.push(round.nodes.slice(i, i + 2));
                    }
                  }

                  return (
                    <div key={round.round} className={s.bracketCol}>
                      <div className={s.bracketColHead}>
                        <strong>{round.title}</strong>
                        <small>
                          {round.nodes.length} {tr('trận', 'matches')}
                        </small>
                      </div>

                      <div className={s.bracketColBody}>
                        {hasPairs
                          ? pairs.map((pair, pIdx) => (
                              <div key={pIdx} className={s.bracketPair}>
                                {pair.map((node) => renderBracketNode(node, hasIncoming, false))}
                              </div>
                            ))
                          : round.nodes.map((node) =>
                              renderBracketNode(node, hasIncoming, isFinalCol)
                            )}
                      </div>
                    </div>
                  );
                })}

                <div className={s.bracketCol}>
                  <div className={s.bracketColHead}>
                    <strong>{tr('Vô địch', 'Champion')}</strong>
                    <small>{en ? event.nameEn : event.nameVi}</small>
                  </div>
                  <div className={s.bracketColBody}>
                    <div className={s.bracketNodeWrap} data-in="true">
                      <div
                        className={s.championCard}
                        data-crowned={diagram.bracket.championName ? 'true' : undefined}
                      >
                        <Trophy size={18} />
                        <div>
                          <span>{tr('Nhà vô địch', 'Champion')}</span>
                          <strong>
                            {diagram.bracket.championName ||
                              tr('Đội thắng Chung kết', 'Final Winner')}
                          </strong>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {diagram.roundRobin && diagram.roundRobin.standings.length > 0 && (
            <div className={s.matrixWrap}>
              <table className={s.matrixTable}>
                <thead>
                  <tr>
                    <th>{tr('Đội / VĐV', 'Team')}</th>
                    {diagram.roundRobin.standings.map((_, idx) => (
                      <th key={idx} className={s.crossDiagHead}>
                        #{idx + 1}
                      </th>
                    ))}
                    <th>{tr('Thắng', 'W')}</th>
                    <th>+/-</th>
                    <th>{tr('Hạng', 'Rank')}</th>
                  </tr>
                </thead>
                <tbody>
                  {diagram.roundRobin.standings.map((rowTeam, rIdx) => (
                    <tr key={rowTeam.entryId}>
                      <td className={s.crossTeamCell}>
                        <strong>
                          #{rIdx + 1} {rowTeam.entryName}
                        </strong>
                      </td>
                      {diagram.roundRobin!.standings.map((colTeam) => {
                        const cell = diagram.roundRobin!.cells[rowTeam.entryId]?.[colTeam.entryId];
                        if (!cell || cell.status === 'self') {
                          return (
                            <td key={colTeam.entryId} className={s.crossSelfCell}>
                              —
                            </td>
                          );
                        }
                        return (
                          <td key={colTeam.entryId} className={s.crossCellTd}>
                            {cell.matchId ? (
                              <button
                                type="button"
                                className={s.crossCellBtn}
                                data-win={
                                  cell.won === true
                                    ? 'true'
                                    : cell.won === false
                                      ? 'false'
                                      : undefined
                                }
                                data-live={cell.status === 'in_progress' ? 'true' : undefined}
                                onClick={() => onSelectMatch(cell.matchId!)}
                              >
                                {cell.text}
                              </button>
                            ) : (
                              <span>{cell.text}</span>
                            )}
                          </td>
                        );
                      })}
                      <td className={s.crossNumCell}>{rowTeam.matchesWon}</td>
                      <td className={s.crossNumCell}>
                        {rowTeam.pointDifference > 0
                          ? `+${rowTeam.pointDifference}`
                          : rowTeam.pointDifference}
                      </td>
                      <td className={s.crossNumCell}>
                        <strong>{rowTeam.rank}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
