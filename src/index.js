const crypto = require("crypto");
const got = require("got");
const { CookieJar } = require("tough-cookie");
const sendNotify = require("./sendNotify");
const moment = require("moment");

let count = 0;
let startTime = undefined;
let csrfToken = crypto.randomBytes(16).toString("hex");

const cookieJar = new CookieJar();
const successLessons = new Set();
const refusedLessons = new Set();

const customGot = got.extend({
  cookieJar,
  timeout: 10000,
});

const api = {
  getOnLessonData:
    "https://changjiang.yuketang.cn/v/course_meta/on_lesson_courses",
  attendLesson: "https://changjiang.yuketang.cn/v/lesson/lesson_info_v2",
  attendLessonV3: "https://changjiang.yuketang.cn/api/v3/lesson/checkin",
  getOnLessonDataV3:
    "https://changjiang.yuketang.cn/api/v3/classroom/on-lesson",
};

const mpHeaders = () => ({
  "X-Client": "miniprogram",
  xtbz: "ykt",
  "x-csrftoken": csrfToken,
  xweb_xhr: "1",
  Accept: "application/json",
  Referer: "https://servicewechat.com/wx8648a74180c18782/32/page-frame.html",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36 MicroMessenger/7.0.20.1781(0x6700143B) NetType/WIFI MiniProgramEnv/Windows WindowsWechat/WMPF WindowsWechat(0x63090a13) UnifiedPCWindowsWechat(0xf2542035) XWEB/26513",
});

const initCookie = async (rawCookie) => {
  const trimmed = rawCookie.trim();
  let hasCsrf = false;

  if (trimmed.includes("=")) {
    const parts = trimmed
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      if (part.toLowerCase().startsWith("csrftoken=")) {
        csrfToken = part.split("=")[1];
        hasCsrf = true;
      }
      await cookieJar.setCookie(part, "https://changjiang.yuketang.cn");
    }
  } else {
    await cookieJar.setCookie(
      `sessionid=${trimmed}`,
      "https://changjiang.yuketang.cn"
    );
  }

  if (!hasCsrf) {
    await cookieJar.setCookie(
      `csrftoken=${csrfToken}`,
      "https://changjiang.yuketang.cn"
    );
  }
  await cookieJar.setCookie(
    "django_language=zh-cn",
    "https://changjiang.yuketang.cn"
  );
};

const getOnLessonInfo = async () => {
  const res = await customGot(api.getOnLessonData).json();
  const on_lessons = res?.data?.on_lessons;
  return on_lessons && on_lessons.length > 0 ? on_lessons : false;
};

const getOnLessonInfoV3 = async () => {
  const res = await customGot(api.getOnLessonDataV3, {
    headers: mpHeaders(),
  }).json();
  const onLessonClassrooms = res?.data?.onLessonClassrooms;
  return onLessonClassrooms && onLessonClassrooms.length > 0
    ? onLessonClassrooms
    : false;
};

const attendLessonV3Request = (lessonId) =>
  customGot(api.attendLessonV3, {
    method: "POST",
    headers: mpHeaders(),
    json: {
      source: 91,
      lessonId: String(lessonId),
      joinIfNotIn: true,
    },
  }).json();

const attendLessonV3 = async ({ lessonId, courseName }) => {
  const key = String(lessonId);
  if (successLessons.has(key) || refusedLessons.has(key)) return;

  const data = await attendLessonV3Request(key);
  if (data.code === 0) {
    console.log("Success:", courseName);
    successLessons.add(key);
    sendNotify("YuKeTang: success", courseName);
  } else {
    console.log("Error:", data);
    if (data.code === 50070) {
      refusedLessons.add(key);
    }
    sendNotify("YukeTang: Error", JSON.stringify(data, null, 2));
  }
};

const attendLesson = async ({ lesson_id, classroom }) => {
  const key = String(lesson_id);
  if (successLessons.has(key)) return;

  const data = await customGot(api.attendLesson, {
    searchParams: { lesson_id: key, source: 1 },
  }).json();
  const name = classroom?.course?.name;
  if (data.success) {
    console.log("Success:", name);
    successLessons.add(key);
    sendNotify("YuKeTang: success", name);
  } else {
    console.log("Error:", data);
    sendNotify("YukeTang: Error", JSON.stringify(data, null, 2));
  }
};

const execCheckIn = async () => {
  console.log(`Number of executions: ${++count}`);
  if (count <= 1) {
    startTime = moment();
  } else {
    const nowTime = moment();
    if (nowTime.diff(startTime, "minute") > 45) {
      sendNotify("YukeTang: End", nowTime.format("YYYY-MM-DD HH:mm:ss"));
      return;
    }
  }
  setTimeout(execCheckIn, 1000 * 20);

  let lessonInfo = false;
  let lessonInfoV3 = false;

  try {
    lessonInfo = await getOnLessonInfo();
  } catch (err) {
    console.log(
      "GetOnInfo V2 Failed:",
      err.response?.statusCode || err.message
    );
  }

  try {
    lessonInfoV3 = await getOnLessonInfoV3();
  } catch (err) {
    console.log(
      "GetOnInfo V3 Failed:",
      err.response?.statusCode || err.message
    );
  }

  if (!lessonInfo && !lessonInfoV3) {
    return;
  }

  if (lessonInfoV3) {
    for (const lesson of lessonInfoV3) {
      try {
        await attendLessonV3(lesson);
      } catch (err) {
        console.log(
          "Attend V3 Failed:",
          err.response?.statusCode || err.message,
          err.response?.body || ""
        );
      }
    }
  }

  if (lessonInfo) {
    for (const lesson of lessonInfo) {
      try {
        await attendLesson(lesson);
      } catch (err) {
        console.log(
          "Attend V2 Failed:",
          err.response?.statusCode || err.message
        );
      }
    }
  }
};

const startUp = async () => {
  const { USER_INFO } = process.env;
  if (!USER_INFO || !USER_INFO.trim()) {
    console.log("Failed: USER_INFO (sessionid) not provided.");
    process.exit(1);
  }
  await initCookie(USER_INFO);
  console.log("Cookie initialized, starting check-in loop...");
  sendNotify("YukeTang: Start", new Date().toLocaleString("zh-CN"));
  execCheckIn();
};

startUp();
