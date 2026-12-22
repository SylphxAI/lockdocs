import Std

structure Site where
  scheme : String
  host : String
  port : Nat
  deriving DecidableEq

structure Grant where
  site : Site
  scope : String
  tag : Nat

def Eligible (s : Site) (path : String) (g : Grant) : Prop :=
  g.site = s ∧ path.startsWith g.scope = true

instance (s : Site) (p : String) (g : Grant) : Decidable (Eligible s p g) := by
  unfold Eligible
  infer_instance

-- Compare against the winner of the suffix: a tie belongs to the later entry.
def choose (s : Site) (p : String) : List Grant → Option Grant
  | [] => none
  | g :: gs =>
    let next := choose s p gs
    if Eligible s p g then
      match next with
      | none => some g
      | some h => if g.scope.utf8ByteSize > h.scope.utf8ByteSize then some g else some h
    else next

theorem confined (s : Site) (p : String) (gs : List Grant) (w : Grant)
    (hw : choose s p gs = some w) : w ∈ gs ∧ w.site = s ∧ p.startsWith w.scope = true := by
  induction gs with
  | nil => simp [choose] at hw
  | cons g gs ih =>
    simp only [choose] at hw
    unfold Eligible at hw
    split at hw
    · split at hw
      · simp_all
      · split at hw <;> simp_all
    · simp_all

theorem denied (s : Site) (p : String) (gs : List Grant) :
    choose s p gs = none ↔ ∀ g ∈ gs, ¬ Eligible s p g := by
  induction gs with
  | nil => simp [choose]
  | cons g gs ih =>
    by_cases h : Eligible s p g
    · cases e : choose s p gs <;> simp [choose, h, e]; split <;> simp
    · simp [choose, h, ih]

theorem longest (s : Site) (p : String) (gs : List Grant) (w : Grant)
    (hw : choose s p gs = some w) : ∀ g ∈ gs, Eligible s p g → g.scope.utf8ByteSize ≤ w.scope.utf8ByteSize := by
  induction gs generalizing w with
  | nil => simp [choose] at hw
  | cons g gs ih =>
    rw [choose] at hw
    dsimp only at hw
    intro c hc he
    cases hn : choose s p gs with
    | none =>
      have hn' := (denied s p gs).mp hn
      rcases List.mem_cons.mp hc with rfl | hm
      · simp [he, hn] at hw; subst w; exact Nat.le_refl _
      · exact False.elim (hn' c hm he)
    | some v =>
      have bound := ih v hn
      rw [hn] at hw
      by_cases hg : Eligible s p g
      · simp only [hg, ite_true] at hw
        split at hw <;> simp only [Option.some.injEq] at hw <;> subst w
        · rcases List.mem_cons.mp hc with rfl | hm
          · exact Nat.le_refl _
          · exact Nat.le_trans (bound c hm he) (by omega)
        · rcases List.mem_cons.mp hc with rfl | hm
          · omega
          · exact bound c hm he
      · simp [hg] at hw
        subst w
        exact bound c (by simpa [show c ≠ g from fun h => hg (h ▸ he)] using hc) he
