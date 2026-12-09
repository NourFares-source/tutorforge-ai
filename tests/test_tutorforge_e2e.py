import io
import os
import time
import requests
from PIL import Image, ImageDraw

API_BASE = os.environ.get("TUTORFORGE_API_BASE", "http://127.0.0.1:8080")


def make_clear_diagram_bytes() -> bytes:
    img = Image.new("RGB", (640, 360), color=(20, 28, 45))
    draw = ImageDraw.Draw(img)
    draw.rectangle([40, 50, 260, 140], outline=(56, 189, 248), width=3)
    draw.text((60, 85), "Silk Road Trade Hub", fill=(241, 245, 249))
    draw.line([(260, 95), (380, 95)], fill=(251, 191, 36), width=4)
    draw.rectangle([380, 50, 600, 140], outline=(52, 211, 153), width=3)
    draw.text((400, 85), "Cultural & Goods Exchange", fill=(241, 245, 249))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def make_pdf_bytes(size_bytes: int) -> bytes:
    header = b"%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n"
    footer = b"\n%%EOF\n"
    if size_bytes <= len(header) + len(footer):
        return header + footer
    padding = b"%" + (b"A" * (size_bytes - len(header) - len(footer) - 1))
    return header + padding + footer


def run_tests():
    suffix = int(time.time())
    tutor_user = f"tutor_e2e_{suffix}"
    student_user = f"student_e2e_{suffix}"

    # 1. Tutor registration requires tutor_email
    bad_tutor = requests.post(
        f"{API_BASE}/auth.php?action=register",
        json={
            "username": f"bad_{suffix}",
            "password": "Password123!",
            "display_name": "Missing Email Tutor",
            "role": "tutor",
            "tutor_email": "",
        },
        timeout=15,
    )
    assert bad_tutor.status_code == 400, f"Expected 400 for missing tutor_email, got {bad_tutor.status_code}"

    # 2. Register valid tutor and student
    t_resp = requests.post(
        f"{API_BASE}/auth.php?action=register",
        json={
            "username": tutor_user,
            "password": "Password123!",
            "display_name": "Prof. Tariq E2E",
            "role": "tutor",
            "tutor_email": f"{tutor_user}@tutorforge.edu",
            "bio": "History & Exam Prep",
        },
        timeout=15,
    )
    assert t_resp.status_code == 201, f"Tutor register failed: {t_resp.text}"
    tutor = t_resp.json()["user"]

    s_resp = requests.post(
        f"{API_BASE}/auth.php?action=register",
        json={
            "username": student_user,
            "password": "Password123!",
            "display_name": "Nadia E2E",
            "role": "student",
        },
        timeout=15,
    )
    assert s_resp.status_code == 201, f"Student register failed: {s_resp.text}"
    student = s_resp.json()["user"]

    # 3. Student AI Study Chat: 1.1 Study Summary with clear image + link
    img_bytes = make_clear_diagram_bytes()
    chat1 = requests.post(
        f"{API_BASE}/study_chat.php",
        data={
            "student_id": str(student["id"]),
            "subject_name": "History",
            "topic_title": f"Silk Road E2E {suffix}",
            "mode": "study_summary",
            "message": "hello , can you help me with studying a history course on the Silk Road",
            "material_text": "Caravans carried silk, paper, and astronomical knowledge across Central Asia.",
            "resource_url": "https://example.org/silk-road-overview",
        },
        files={"image": ("diagram.png", img_bytes, "image/png")},
        timeout=45,
    )
    assert chat1.status_code == 200, f"study_summary failed: {chat1.text}"
    chat1_data = chat1.json()
    assert isinstance(chat1_data.get("reply"), str) and len(chat1_data["reply"]) > 10
    topic_id = chat1_data.get("topic_id")
    assert topic_id is not None

    # 4. Student AI Study Chat: 1.2 Homework Help
    chat2 = requests.post(
        f"{API_BASE}/study_chat.php",
        data={
            "student_id": str(student["id"]),
            "subject_name": "History",
            "topic_id": str(topic_id),
            "mode": "homework_help",
            "message": "Explain why oasis towns mattered along desert trade routes.",
        },
        timeout=45,
    )
    assert chat2.status_code == 200, f"homework_help failed: {chat2.text}"

    # 5. Student AI Study Chat: 1.3 Exam MCQ Prep with trick questions
    chat3 = requests.post(
        f"{API_BASE}/study_chat.php",
        data={
            "student_id": str(student["id"]),
            "subject_name": "History",
            "topic_id": str(topic_id),
            "mode": "exam_mcq",
            "message": "Prepare an exam MCQ with trick questions for this topic.",
        },
        timeout=45,
    )
    assert chat3.status_code == 200, f"exam_mcq failed: {chat3.text}"

    # 6. Tutor uploads material + checks 10 MB PDF size limit
    oversized_pdf = make_pdf_bytes(11 * 1024 * 1024)
    bad_pdf = requests.post(
        f"{API_BASE}/materials.php",
        data={
            "author_user_id": str(tutor["id"]),
            "subject_name": "History",
            "topic_id": str(topic_id),
            "material_type": "pdf",
            "title": "Too Large PDF",
            "include_solution": "1",
        },
        files={"file": ("oversized.pdf", oversized_pdf, "application/pdf")},
        timeout=30,
    )
    assert bad_pdf.status_code == 400, f"Expected 400 for >10MB PDF, got {bad_pdf.status_code}"

    valid_pdf = make_pdf_bytes(256 * 1024)
    good_pdf = requests.post(
        f"{API_BASE}/materials.php",
        data={
            "author_user_id": str(tutor["id"]),
            "subject_name": "History",
            "topic_id": str(topic_id),
            "material_type": "pdf",
            "title": "Lecture Notes PDF",
            "include_solution": "1",
        },
        files={"file": ("notes.pdf", valid_pdf, "application/pdf")},
        timeout=30,
    )
    assert good_pdf.status_code == 201, f"Valid PDF upload failed: {good_pdf.text}"

    # 7. Subscription request -> Tutor accepts -> Student sees subscribed tutor
    sub_req = requests.post(
        f"{API_BASE}/subscriptions.php",
        json={"student_id": student["id"], "tutor_id": tutor["id"]},
        timeout=15,
    )
    assert sub_req.status_code == 201, f"Subscription request failed: {sub_req.text}"

    tutor_subs = requests.get(
        f"{API_BASE}/subscriptions.php?tutor_id={tutor['id']}",
        timeout=15,
    ).json()["subscriptions"]
    assert len(tutor_subs) >= 1
    sub_id = tutor_subs[0]["id"]

    accept_resp = requests.patch(
        f"{API_BASE}/subscriptions.php",
        json={"subscription_id": sub_id, "tutor_id": tutor["id"], "status": "accepted"},
        timeout=15,
    )
    assert accept_resp.status_code == 200, f"Accept subscription failed: {accept_resp.text}"

    student_subs = requests.get(
        f"{API_BASE}/subscriptions.php?student_id={student['id']}",
        timeout=15,
    ).json()["subscriptions"]
    accepted = [s for s in student_subs if s["tutor_id"] == tutor["id"] and s["status"] == "accepted"]
    assert len(accepted) == 1 and accepted[0]["tutor_email"] == f"{tutor_user}@tutorforge.edu"

    print("ALL TUTORFORGE AI E2E TESTS PASSED!")


if __name__ == "__main__":
    run_tests()