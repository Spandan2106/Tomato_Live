
    console.table(result.rows);
  } catch (error) {
    console.error(error);
  } finally {
    await db.end();
  }
}

main();