# chess-ish: precise rules

Status: approved with Phase 1 and implemented by `packages/engine`. Section 4 was corrected during Phase 2 review.
Rules marked **[D]** are my decision where `prompt.txt` is silent or ambiguous. Everything else comes from the spec or standard chess.

## 1. Terms

| Term | Meaning |
|---|---|
| Move | One action by one player ("individual move", a ply). Castling is one move; so is moving the Sentinel. |
| `ply` | Number of completed moves. Starts at 0. |
| Seat | The person, `A` or `B`. Never changes during a game. A starts as White. |
| Colour | White or Black. Pieces and seats change colour at each rotation. |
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
7. If `ply` is a multiple of 5, rotate.
8. If `ply` is a multiple of 10, run the disable event.
9. Record the position and check for threefold repetition.

- **[D]** At multiples of 10, rotation happens before disabling. The order cannot change who is affected.
- **[D]** A game that ends on move 5, 10, ... ends before the rotation, so the final board is the one the players saw. The result is the same either way (section 3.3).

## 3. Rotation

### 3.1 Transformation

Squares are numbered a1 = 0, b1 = 1, ... h8 = 63. After moves 5, 10, 15, ...:

| Property | Change |
|---|---|
| Every piece, Sentinel included | square `s` becomes `63 - s` (e1 becomes d8) |
| Ordinary pieces | White becomes Black, Black becomes White |
| Sentinel | stays neutral; activation is unchanged |
| Seats | exchange colours |
| Seat to move | unchanged: still the player who did not just move |
| Colour to move | flips with that seat's colour |
| En passant target | `s` becomes `63 - s`, and it stays usable for the next move |
| Castling rights | stay with the same king and rook |
| Disabled piece | tracked by piece identity, so unaffected |
| `ply`, halfmove clock, repetition history | unchanged |

Consequence: White is always to move right after a rotation, because each five-move segment starts and ends with White.

### 3.2 Castling after a rotation

After an odd number of rotations the kings stand on the d-file. Castling keeps its meaning relative to the pieces:

| Rotations so far | White king | Short | Long |
|---|---|---|---|
| Even | e1 | K to g1, R h1 to f1 | K to c1, R a1 to d1 |
| Odd | d1 | K to b1, R a1 to c1 | K to f1, R h1 to e1 |

Black uses the same files on rank 8. Pawns need no special rule: White pawns still advance up the board from rank 2 and Black pawns down from rank 7.

### 3.3 Important consequence: you keep your own army

The spec asks for three things at once: rotate the board, flip every piece's colour, and exchange the players' colours. The two colour changes cancel out. If you were White, your pieces turn Black and you now play Black, so **you still command the same pieces**, now on the far side of the board.

The new position is an exact mirror of the old one. Legal moves, checks and results correspond one to one. I checked this on 57,467 random standard-chess positions with 0 mismatches (castling rights removed, because a standard library cannot castle from the d-file; Phase 2 tests cover castling and the Sentinel).

So the rotation is a real change of coordinates, colours and orientation, and it challenges the player's perception, but it gives neither side an advantage. It can never create or remove a check.

**Alternative, not recommended:** let players take over each other's armies. Then the army that just moved would move again, under its new owner. If move 5 gave check, the side to move could simply capture the king. In random standard games this happened at 1,147 of 35,739 rotations (3.2%). Extra rules would be needed to repair that, and it contradicts "the player who was White now controls Black" combined with "White becomes Black".

### 3.4 Camera

**[D]** By default the camera stays fixed, so pieces visibly travel to the other side. A setting, "keep my pieces at the bottom", turns the view with the player. With that setting on, pieces stay in place on screen and only change colour. The camera never affects game state.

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

Two positions are the same for repetition if all of these match after undoing rotations: each seat's piece placement, seat to move, castling rights, an en passant capture that is actually legal, Sentinel square and activation, and the disabled piece with its remaining duration.

## 7. Invariants the engine tests enforce

1. Each seat has exactly one king, and the seat not to move is never in check.
2. Every ordinary piece's colour equals its owner's current colour.
3. Seat A is White exactly when the number of completed rotations is even.
4. There is exactly one Sentinel, and it never shares a square.
5. Rotating twice restores the original position.
6. Rotation preserves legal moves, check, checkmate and stalemate.
7. Freezing or disabling never changes who is in check.
8. At most one piece is disabled, with 1 or 2 moves remaining; it is never a king or the Sentinel.
9. Replaying a game's recorded moves and random outcomes gives an identical state.
