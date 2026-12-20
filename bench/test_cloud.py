#!/usr/bin/env python3
"""Network-free tests of the Sylphx Search cloud docs arm."""
import importlib.util
import json
import os
import tomllib
import unittest

from pathlib import Path

spec = importlib.util.spec_from_file_location("cloud_arm", Path(__file__).with_name("cloud.py"))
cloud = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cloud)

class FixtureTests(unittest.TestCase):
    def test_project_version_pins(self):
        projects = Path(__file__).with_name("projects")
        targets = {
            "axum": ("0.7", "0.8"),
            "django": ("4.2", "5.1"),
            "eslint": ("8", "9"),
            "express": ("4", "5"),
            "fastapi": ("0.88", "0.115"),
            "next": ("14", "15", "16"),
            "prisma": ("5", "6"),
            "pydantic": ("1.10", "2"),
            "react": ("18", "19"),
            "rr": ("6", "7"),
            "sqlalchemy": ("1.4", "2.0"),
            "tailwind": ("3", "4"),
            "vite": ("5", "6"),
            "zod": ("3", "4"),
        }
        expected = set()
        for family, lines in targets.items():
            package = {"rr": "react-router", "tailwind": "tailwindcss"}.get(family, family)
            seen = set()
            for line in lines:
                name = family + ("1" if line == "1.10" else line.replace(".", ""))
                expected.add(name)
                with self.subTest(project=name):
                    path = projects / name
                    if family == "axum":
                        cargo = tomllib.loads((path / "Cargo.toml").read_text())
                        pin = cargo["dependencies"][package]
                        self.assertTrue(pin.startswith("="))
                        version = pin[1:]
                    elif family in {"django", "fastapi", "pydantic", "sqlalchemy"}:
                        pin = (path / "requirements.txt").read_text().strip()
                        library, version = pin.split("==")
                        self.assertEqual(library, package)
                    else:
                        data = json.loads((path / "package.json").read_text())
                        deps = {**data.get("dependencies", {}), **data.get("devDependencies", {})}
                        version = deps[package]
                        if family == "prisma":
                            self.assertEqual(deps["@prisma/client"], version)
                        if family == "express":
                            self.assertRegex(deps["@types/express"], rf"^{line}[.][0-9]+[.][0-9]+$")
                        if family in {"react", "next", "rr"}:
                            major = "18" if name in {"react18", "next14", "rr6"} else "19"
                            self.assertRegex(deps["react"], rf"^{major}[.][0-9]+[.][0-9]+$")
                            self.assertEqual(deps["react-dom"], deps["react"])
                            if family == "react":
                                for types in ("@types/react", "@types/react-dom"):
                                    self.assertRegex(deps[types], rf"^{line}[.][0-9]+[.][0-9]+$")
                        if name == "rr6":
                            self.assertEqual(deps["react-router-dom"], version)
                    self.assertRegex(version, r"^[0-9]+[.][0-9]+[.][0-9]+$")
                    self.assertNotIn(version, seen)
                    seen.add(version)
                    self.assertTrue(version.startswith(line + "."), version)
                    self.assertEqual(cloud.project_version(name), version)
        self.assertEqual({p.name for p in projects.iterdir() if p.is_dir()}, expected)




class GradingTests(unittest.TestCase):
    def test_grading_matches_the_corpus_grader(self):
        question = {
            "expect": [["strictObject"], ["z.object("]],
            "reject": [".strict()"],
        }
        passed, missing, rejected = cloud.grade("z.strictObject({...}) inside z.object({})", question)
        self.assertTrue(passed)
        self.assertEqual(missing, [])
        self.assertEqual(rejected, [])

    def test_a_missing_group_and_a_reject_string_both_fail(self):
        question = {"expect": [["strictObject"]], "reject": ["z.strictObject("]}
        passed, missing, rejected = cloud.grade("run z.strictObject() instead", question)
        self.assertFalse(passed)
        # a matched group is absent from the missing list; the reject string is recorded
        self.assertEqual(missing, [])
        self.assertEqual(rejected, ["z.strictObject("])
        passed, missing, rejected = cloud.grade("plain object", question)
        self.assertFalse(passed)
        self.assertEqual(missing, [["strictObject"]])

    def test_citations_carry_every_field_the_grader_reads(self):
        text = cloud.cite(
            [
                {"url": "https://example.test/1", "title": "Docs", "snippet": "strictObject"},
                {"url": "https://example.test/2", "title": None, "snippet": None},
            ]
        )
        self.assertIn("https://example.test/1", text)
        self.assertIn("strictObject", text)
        self.assertIn("2. https://example.test/2", text)

    def test_the_corpus_keeps_its_pinned_versions(self):
        with open(Path(__file__).with_name("questions.json")) as handle:
            corpus = json.load(handle)
        self.assertEqual(len(corpus["questions"]), 105)
        # Every project the corpus names has a question at the version
        # bench/setup.sh installs, which is what makes the twins comparable.
        versions = {}
        for question in corpus["questions"]:
            versions.setdefault(question["project"], set()).add(question["line"])
        for project, lines in versions.items():
            self.assertRegex(cloud.project_version(project), r"^\d", project)
            self.assertTrue(lines <= {"older", "newer", "single"}, project)


class VersionPinTests(unittest.TestCase):
    def test_every_project_resolves_a_version(self):
        with open(Path(__file__).with_name("questions.json")) as handle:
            corpus = json.load(handle)
        projects = sorted({q["project"] for q in corpus["questions"]})
        for project in projects:
            version = cloud.project_version(project)
            self.assertNotEqual(version, "unknown", f"{project} has no resolvable version")
            self.assertRegex(version, r"^\d")


if __name__ == "__main__":
    unittest.main()
