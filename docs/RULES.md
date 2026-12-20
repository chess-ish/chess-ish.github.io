# chess-ish: precise rules

Status: approved with Phase 1 and implemented by `packages/engine`. Section 4 was corrected during Phase 2 review. Section 3 was replaced after Phase 11 at the user's request: the players now exchange armies instead of the board turning.
Rules marked **[D]** are my decision where `prompt.txt` is silent or ambiguous. Everything else comes from the spec or standard chess.

## 1. Terms

| Term | Meaning |
|---|---|
| Move | One action by one player ("individual move", a ply). Castling is one move; so is moving the Sentinel. |
| `ply` | Number of completed moves. Starts at 0. |
| Seat | The person, `A` or `B`. Never changes during a game. A starts as White. |
| Colour | White or Black. A piece's colour never changes. Seats exchange colours, and with them their armies, at each exchange of sides. |
| Ordinary piece | Any piece except the Sentinel. Kings are ordinary. |
| Immobile | Frozen or disabled (or both). |

## 2. What happens on each move

The engine processes a move in this order and returns one new state. No intermediate state is ever exposed.

1. Reject the move if the game is over, it is not this seat's turn, or the move is illegal.
2. Apply the move, including capture, castling, en passant and promotion. Update castling rights, the en passant target and the halfmove clock.
3. If the Sentinel moved for the first time, activate it permanently.
4. Count down an active disable, releasing the piece at zero.
5. Increase `ply` and pass the turn to the other seat.
6. Check for checkmate, stalemate, dead position and the 50-move rule. If the game is over, stop here.
7. If `ply` is a multiple of 5, exchange sides (section 3).
8. If `ply` is a multiple of 10, run the disable event.
9. After an exchange, check again whether the seat to move has a legal move (section 3.3).
10. Record the position and check for threefold repetition.

- **[D]** At multiples of 10, the exchange happens before disabling, so the disabled piece belongs to the affected seat after the exchange.
- A game that ends on move 5, 10, ... ends before the exchange, so the final position is the one the players saw.

## 3. Exchange of sides

### 3.1 What changes

After moves 5, 10, 15, ... the players exchange armies: you take over your opponent's pieces, colour and position, and your opponent takes over yours.

| Property | Change |
|---|---|
| Pieces, Sentinel included | stay on their squares and keep their colour |
| Owner of every ordinary piece | the other seat |
| Seats | exchange colours: the player who was White now plays Black |
| Seat to move | unchanged: still the player who did not just move |
| Colour to move | therefore the colour that just moved: **the same army moves twice in a row**, under its new owner |
| Castling rights | stay with their king and rook, and so pass to the new owner |
| En passant target | lapses, because the army that could have used it does not move next |
| Captured pieces | pass to the other seat with the rest of their army |
| Disabled piece | tracked by piece identity, so it stays disabled, now for its new owner |
| `ply`, halfmove clock | unchanged |

Because 5 is odd, either the players or the armies can keep alternating, not both. The players keep alternating, so the army that made move 5 also makes move 6.

Kings always stand on the e-file at the start and castle there as in standard chess, whoever owns them.

### 3.2 No check just before an exchange

The army that gives check on move 5, 10, 15, ... would move again straight after and could take the king. So:

**A move that gives check is illegal when it is move 5, 10, 15, ..., unless it is checkmate.** This includes discovered check. Checkmate and stalemate on such a move end the game before the exchange.

### 3.3 Stuck after an exchange

The colour that moves after an exchange is the one that just moved, so it can happen that it has no legal move, for example when all its pieces are blocked or frozen. It cannot be in check, because it has just moved and no move may leave one's own king in check. So this is stalemate, a draw.

### 3.4 Camera

By default each player's own army is at the bottom of the screen, so **the board turns half way round at every exchange**. This setting, "Keep my pieces at the bottom", is on for everyone, including players who had switched it off before the exchange of armies was introduced. Switched off, the player who started as White always sees White at the bottom and plays from the top after an odd number of exchanges. The camera never affects game state.

## 4. Temporary disabling

After moves 10, 20, 30, ... one random piece is disabled for the next two moves. The affected player alternates:

| Event after move | Affected player | Disabled during | Turn the owner plays without it |
|---|---|---|---|
| 10, 30, 50, ... | Seat A, who started as White | 11 and 12 | 11 |
| 20, 40, 60, ... | Seat B | 21 and 22 | 22 |

Each event costs the owner exactly one turn with that piece. Alternating replaces the original wording, "the player whose turn it is", at the user's request: an even number of moves always precedes the event, so that wording always meant seat A.

- Never a king, never the Sentinel. All other piece types are equally likely per piece.
- A disabled piece cannot move, and a disabled rook cannot castle.
- It can be captured, which ends the effect.
- **[D]** A frozen piece may be chosen. The effects are independent.
- **[D]** **The event never decides the game.** A piece is not eligible if losing it could turn into checkmate or stalemate before its owner's next turn. For seat B this includes every move A could make first. A checkmate that would work anyway does not count.
- If no piece is eligible, the event is skipped and both players are told.
- The server makes the random choice. Clients and the bot learn it only after it happens.

## 5. The Sentinel

### 5.1 Movement

- Starts on d4, d5, e4 or e5, chosen at random by the server.
- Moves like a rook to empty squares. It cannot capture, be captured, be promoted, be disabled or be frozen.
- Either seat may move it on their turn. That uses the turn and adds one to the halfmove clock.
- It blocks lines like any piece: pawns cannot push into it, sliders stop before it, and nobody can castle through it.
- It attacks nothing, so it never gives check itself.

A Sentinel move is legal only if, afterwards:

1. the mover's king is not in check (standard rule), and
2. the opponent's king is not in check.

Rule 2 forbids discovered check by moving the Sentinel off a line. The spec says it "cannot put either king in check", and I apply that strictly.

### 5.2 Freezing

Before its first move the Sentinel freezes nothing. Once activated, it freezes the first ordinary piece in each of its four directions, at most four pieces, of either colour and including kings.

- Freezing is **calculated from the current position**, never stored. It therefore updates when the Sentinel moves and also when another piece enters or leaves its view.
- Freezing is tested at the start of the turn. A frozen piece cannot move, even to leave the Sentinel's view.
- Castling needs both the king and the rook to be mobile.
- Frozen pieces can be captured, including en passant.

### 5.3 Immobile pieces still attack

**[D]** A frozen or disabled piece still gives check, guards squares and defends other pieces, exactly as a pinned piece does in standard chess.

This is required for consistency. If immobile pieces lost their attack, a piece becoming mobile again could suddenly attack a king on the wrong player's turn. That king could be captured, a state chess does not allow. With this rule, freezing and disabling can never create or remove a check.

### 5.4 Check, checkmate and stalemate

A player in check must make a legal move that ends the check. Allowed answers:

| Answer | Condition |
|---|---|
| Move the king | king not frozen |
| Capture the checking piece | capturing piece not immobile |
| Block with an ordinary piece | blocking piece not immobile |
| Block with the Sentinel | Sentinel can reach the square, and the move passes 5.1 |

Freezing the checking piece does **not** answer the check, because it still attacks. This is how the engine prevents the Sentinel from being used to escape checkmate.

- **Checkmate:** in check with no legal move, Sentinel moves included.
- **Stalemate:** not in check with no legal move, Sentinel moves included. If only Sentinel moves exist, one must be played.
- A frozen king in check with no legal answer is checkmated.
- A Sentinel move can never deliver checkmate, because it can never give check.

### 5.5 Example

The black king on h8 is frozen by the Sentinel on h5. A white knight lands on f7 with check. The king cannot move, a knight's check cannot be blocked, and no black piece can capture the knight. This is checkmate, even if White has only a king and that knight.

## 6. Draws and other endings

| Ending | Rule |
|---|---|
| Stalemate | Automatic. |
| Dead position | **Only king against king.** Section 5.5 shows that king and knight can mate with a frozen king, and an adjacent bishop can too. Standard "insufficient material" draws would be wrong here. |
| 50-move rule | **[D]** Automatic at 100 moves without a capture or pawn move. Checkmate takes priority. |
| Threefold repetition | **[D]** Automatic. |
| Agreement, resignation | Supported. |
| Timeout | The player loses, unless the opponent has only a king, which is a draw. |

Two positions are the same for repetition if all of these match: the placement of every piece by colour, the colour to move, which seat plays White, castling rights, an en passant capture that is actually legal, Sentinel square and activation, and the disabled piece with its remaining duration. The same board with the armies exchanged is a different position, because each player commands the other army.

## 7. Invariants the engine tests enforce

1. Each seat has exactly one king, and the seat not to move is never in check.
2. Every ordinary piece's colour equals its owner's current colour, and never changes.
3. Seat A is White exactly when the number of completed exchanges is even.
4. There is exactly one Sentinel, and it never shares a square.
5. Exchanging twice restores the original position, apart from a lapsed en passant target.
6. After an exchange, the other seat has exactly the moves the first seat had with that army.
7. On move 5, 10, 15, ... no legal move gives check unless it mates.
8. Freezing or disabling never changes who is in check.
9. At most one piece is disabled, with 1 or 2 moves remaining; it is never a king or the Sentinel.
10. Replaying a game's recorded moves and random outcomes gives an identical state.
