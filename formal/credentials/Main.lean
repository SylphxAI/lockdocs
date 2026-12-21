import Policy
import Std.Internal.Parsec

-- Compact NDJSON: one flat JSON array of naturals per request. Strings are
-- length-prefixed Unicode scalar sequences. No JSON escaping or compiler imports.
open Std.Internal.Parsec Std.Internal.Parsec.String

def numbers : Parser (Array Nat) := do
  skipChar '['
  let first ← digits
  let rest ← many (skipChar ',' *> digits)
  let ns := #[first] ++ rest
  skipChar ']'
  eof
  return ns

abbrev Decode := StateT (List Nat) (Except String)

def takeNat : Decode Nat := do
  match ← get with
  | [] => throw "short request"
  | n :: ns => set ns; return n

def textField : Decode String := do
  let cs ← (List.range (← takeNat)).mapM fun _ => takeNat
  return String.ofList (cs.map Char.ofNat)

def readSite : Decode Site := do
  return ⟨← textField, ← textField, ← takeNat⟩

def decision : Decode (Option Nat) := do
  let site ← readSite
  let path ← textField
  let grants ← (List.range (← takeNat)).mapM (fun _ => do
    pure (Grant.mk (← readSite) (← textField) (← takeNat)))
  unless (← get).isEmpty do throw "trailing data"
  return (choose site path grants).map Grant.tag

def main : IO Unit := do
  let input ← IO.getStdin
  let output ← IO.getStdout
  repeat
    let line ← input.getLine
    if line.isEmpty then break
    let ns ← IO.ofExcept (numbers.run line.trimAscii.toString)
    let answer ← IO.ofExcept (decision.run' ns.toList)
    output.putStrLn (answer.map toString |>.getD "null")
    output.flush
